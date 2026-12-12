import type { Diagnostic, Graph, GraphEdge, GraphNode, SourceFile } from '../types';
import {
  asArray,
  diag,
  isObj,
  isPlaceholderValue,
  lineOfPath,
  looksLikeSecretName,
  mkEdge,
  mkNode,
  parseYaml,
  str,
  yamlSyntaxDiagnostics,
} from '../util';

const DB_PORTS = new Set(['3306', '5432', '27017', '6379', '9200', '1433', '5984', '11211']);

function portParts(p: unknown): { host?: string; container: string; raw: string; bind?: string } {
  if (isObj(p)) {
    return { host: p.published !== undefined ? str(p.published) : undefined, container: str(p.target), raw: `${p.published ?? ''}:${p.target}` };
  }
  const raw = str(p);
  const noProto = raw.replace(/\/(tcp|udp)$/, '');
  const parts = noProto.split(':');
  if (parts.length === 1) return { container: parts[0], raw };
  if (parts.length === 2) return { host: parts[0], container: parts[1], raw };
  return { bind: parts[0], host: parts[1], container: parts[2], raw };
}

function envEntries(env: unknown): [string, string][] {
  if (Array.isArray(env)) return env.map((e) => { const s = str(e); const i = s.indexOf('='); return (i < 0 ? [s, ''] : [s.slice(0, i), s.slice(i + 1)]) as [string, string]; });
  if (isObj(env)) return Object.entries(env).map(([k, v]) => [k, str(v)]);
  return [];
}

function dependsOn(svc: any): string[] {
  const d = svc?.depends_on;
  if (Array.isArray(d)) return d.map(str);
  if (isObj(d)) return Object.keys(d);
  return [];
}

export function lintCompose(file: SourceFile): Diagnostic[] {
  const out: Diagnostic[] = [];
  const p = parseYaml(file.content);
  out.push(...yamlSyntaxDiagnostics(file.path, p));
  const y = p.docs[0];
  const data = y?.data;
  if (!isObj(data)) return out;
  const f = file.path;
  // Override files only patch services defined in the base file: skip completeness checks.
  const isOverride = /(^|\/)(docker-)?compose\.override\.ya?ml$/.test(f);
  if ('version' in data) out.push(diag(f, lineOfPath(y, ['version']), 'info', 'DC001', 'The top-level "version" key is obsolete in Compose v2+.'));
  const services = isObj(data.services) ? data.services : {};
  const nets = new Set(Object.keys(isObj(data.networks) ? data.networks : {}));
  const vols = new Set(Object.keys(isObj(data.volumes) ? data.volumes : {}));
  if (!Object.keys(services).length && !isOverride) out.push(diag(f, 1, 'warning', 'DC002', 'No services defined.'));

  for (const [name, raw] of Object.entries(services)) {
    const s: any = isObj(raw) ? raw : {};
    const L = (k?: string) => lineOfPath(y, k ? ['services', name, k] : ['services', name]);
    if (!s.image && !s.build && !isOverride) out.push(diag(f, L(), 'error', 'DC010', `Service "${name}" needs an "image" or a "build".`));
    if (typeof s.image === 'string' && !s.build) {
      if (s.image.endsWith(':latest')) out.push(diag(f, L('image'), 'warning', 'DC011', `"${s.image}": avoid :latest, pin a version.`));
      else if (!/[:@]/.test(s.image.split('/').pop() ?? '') && !s.image.includes('$')) out.push(diag(f, L('image'), 'warning', 'DC011', `"${s.image}" has no tag (defaults to :latest).`));
    }
    if (s.privileged === true) out.push(diag(f, L('privileged'), 'warning', 'DC020', `Service "${name}" runs privileged: grants nearly full host access.`));
    if (s.network_mode === 'host') out.push(diag(f, L('network_mode'), 'info', 'DC021', `Service "${name}" uses the host network (no isolation).`));
    if (asArray(s.volumes).some((v) => /docker\.sock/.test(str(isObj(v) ? v.source : v))))
      out.push(diag(f, L('volumes'), 'warning', 'DC022', `Service "${name}" mounts the Docker socket: equivalent to root on the host.`));
    for (const [k, v] of envEntries(s.environment)) {
      if (looksLikeSecretName(k) && v && !isPlaceholderValue(v))
        out.push(diag(f, L('environment'), 'warning', 'DC030', `Inline secret in "${k}": use "secrets:" or an .env file kept out of git.`));
    }
    for (const port of asArray(s.ports)) {
      const pp = portParts(port);
      if (pp.host && !pp.bind && DB_PORTS.has(pp.container))
        out.push(diag(f, L('ports'), 'info', 'DC031', `Database port ${pp.container} is published on all interfaces: bind to 127.0.0.1 (127.0.0.1:${pp.host}:${pp.container}).`));
    }
    for (const dep of dependsOn(s)) if (!(dep in services)) out.push(diag(f, L('depends_on'), 'error', 'DC040', `depends_on references unknown service "${dep}".`));
    const sn = Array.isArray(s.networks) ? s.networks.map(str) : isObj(s.networks) ? Object.keys(s.networks) : [];
    for (const n of sn) if (!nets.has(n) && n !== 'default' && n !== 'host' && n !== 'none') out.push(diag(f, L('networks'), 'error', 'DC041', `Network "${n}" is not declared at top level.`));
    for (const v of asArray(s.volumes)) {
      const src = isObj(v) ? str(v.source) : str(v).split(':')[0];
      if (src && !/^[./~$]/.test(src) && !/^[A-Za-z]:/.test(src) && !vols.has(src) && !(isObj(v) && v.type === 'bind'))
        out.push(diag(f, L('volumes'), 'error', 'DC042', `Named volume "${src}" is not declared at top level.`));
    }
    if (!isOverride && !s.restart && !s.deploy?.restart_policy && s.image) out.push(diag(f, L(), 'info', 'DC050', `Service "${name}" has no restart policy.`));
    if (!isOverride && !s.healthcheck && s.image && !/^(busybox|alpine)/.test(str(s.image))) out.push(diag(f, L(), 'info', 'DC051', `Service "${name}" has no healthcheck (depends_on conditions need one).`));
    if (!isOverride && !s.deploy?.resources && !s.mem_limit && !s.cpus) out.push(diag(f, L(), 'info', 'DC052', `Service "${name}" has no resource limits.`));
    if (!isOverride && s.user === undefined && s.privileged !== true && s.image && !s.build) out.push(diag(f, L(), 'info', 'DC053', `Service "${name}": consider "user:" to avoid running as root.`));
  }
  return out;
}

export function composeGraph(file: SourceFile): Graph {
  const p = parseYaml(file.content);
  const y = p.docs[0];
  const data = y?.data;
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  const notes: string[] = [];
  if (!isObj(data)) return { title: 'Compose', nodes, edges, notes };
  const services = isObj(data.services) ? data.services : {};
  const f = file.path;
  const published: { svc: string; label: string }[] = [];
  const netIds = new Set<string>();
  const addNet = (n: string, line: number) => {
    const id = `net:${n}`;
    if (netIds.has(id)) return id;
    netIds.add(id);
    const decl = isObj(data.networks) && isObj(data.networks[n]) ? data.networks[n] : {};
    nodes.push(mkNode({ id, label: n, kind: 'network', category: 'network', file: f, line, meta: { driver: str(decl.driver) || 'bridge', external: decl.external ? 'yes' : '' } }));
    return id;
  };
  if (isObj(data.networks)) for (const n of Object.keys(data.networks)) addNet(n, lineOfPath(y, ['networks', n]));

  for (const [name, raw] of Object.entries(services)) {
    const s: any = isObj(raw) ? raw : {};
    const line = lineOfPath(y, ['services', name]);
    const ports = asArray(s.ports).map((x) => portParts(x));
    const buildCtx = isObj(s.build) ? str(s.build.context) : str(s.build);
    nodes.push(
      mkNode({
        id: `svc:${name}`,
        label: name,
        kind: 'service',
        category: 'compute',
        file: f,
        line,
        meta: {
          image: str(s.image),
          build: buildCtx,
          ports: ports.map((x) => x.raw).join(', '),
          restart: str(s.restart),
          replicas: str(s.deploy?.replicas),
          healthcheck: s.healthcheck ? 'yes' : '',
          command: Array.isArray(s.command) ? s.command.join(' ') : str(s.command),
        },
        extra: JSON.stringify(s),
      }),
    );
    for (const port of ports) if (port.host) published.push({ svc: name, label: `${port.host}→${port.container}` });
    for (const d of dependsOn(s)) edges.push(mkEdge(`svc:${d}`, `svc:${name}`, { kind: 'depends', label: isObj(s.depends_on) ? str(s.depends_on[d]?.condition) : '' }));
    const sn = Array.isArray(s.networks) ? s.networks.map(str) : isObj(s.networks) ? Object.keys(s.networks) : [];
    if (s.network_mode && s.network_mode !== 'host') {
      const m = /^service:(.+)$/.exec(str(s.network_mode));
      if (m) edges.push(mkEdge(`svc:${m[1]}`, `svc:${name}`, { kind: 'network', label: 'shares network' }));
    }
    const nets = sn.length ? sn : s.network_mode ? [] : ['default'];
    for (const n of nets) {
      const id = addNet(n, n === 'default' ? 1 : lineOfPath(y, ['networks', n]));
      edges.push(mkEdge(id, `svc:${name}`, { kind: 'network' }));
    }
    const vols = new Set<string>();
    for (const v of asArray(s.volumes)) {
      const src = isObj(v) ? str(v.source) : str(v).split(':')[0];
      if (src && !/^[./~$]/.test(src) && !vols.has(src)) {
        vols.add(src);
        const id = `vol:${src}`;
        if (!nodes.some((n) => n.id === id)) nodes.push(mkNode({ id, label: src, kind: 'volume', category: 'storage', file: f, line: lineOfPath(y, ['volumes', src]), meta: {} }));
        edges.push(mkEdge(`svc:${name}`, id, { kind: 'data' }));
      }
    }
    for (const sec of asArray(s.secrets)) {
      const sname = isObj(sec) ? str(sec.source) : str(sec);
      const id = `sec:${sname}`;
      if (!nodes.some((n) => n.id === id)) nodes.push(mkNode({ id, label: sname, kind: 'secret', category: 'security', file: f, line: lineOfPath(y, ['secrets', sname]), meta: {} }));
      edges.push(mkEdge(id, `svc:${name}`, { kind: 'ref' }));
    }
    for (const c of asArray(s.configs)) {
      const cname = isObj(c) ? str(c.source) : str(c);
      const id = `cfg:${cname}`;
      if (!nodes.some((n) => n.id === id)) nodes.push(mkNode({ id, label: cname, kind: 'config', category: 'config', file: f, line: lineOfPath(y, ['configs', cname]), meta: {} }));
      edges.push(mkEdge(id, `svc:${name}`, { kind: 'ref' }));
    }
    for (const l of asArray(s.links)) {
      const target = str(l).split(':')[0];
      if (target in services) edges.push(mkEdge(`svc:${name}`, `svc:${target}`, { kind: 'network', label: 'link', dashed: true }));
    }
  }
  if (published.length) {
    nodes.push(mkNode({ id: 'host', label: 'Host / Internet', kind: 'external', category: 'external', file: f, line: 1, meta: {} }));
    for (const pub of published) edges.push(mkEdge('host', `svc:${pub.svc}`, { kind: 'network', label: pub.label }));
  }
  notes.push(`${Object.keys(services).length} service(s)`);
  return { title: 'Docker Compose', nodes, edges, notes };
}
