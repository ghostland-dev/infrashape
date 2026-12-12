import type { Diagnostic, Graph, GraphEdge, GraphNode, SourceFile } from '../types';
import { asArray, basename, dedupeEdges, diag, dirname, isObj, isPlaceholderValue, lineOfPath, looksLikeSecretName, mkEdge, mkNode, parseYaml, str, yamlSyntaxDiagnostics } from '../util';

/** Nearest ancestor directory that contains a Chart.yaml (or best guess). */
export function chartRootOf(path: string, all: string[]): string {
  let dir = dirname(path);
  for (;;) {
    if (all.includes(dir ? `${dir}/Chart.yaml` : 'Chart.yaml')) return dir;
    if (!dir) break;
    dir = dirname(dir);
  }
  const m = /^(.*?)\/?templates\//.exec(path);
  return m ? m[1].replace(/\/$/, '') : dirname(path);
}

export function helmScope(files: SourceFile[], path: string): SourceFile[] {
  const root = chartRootOf(path, files.map((f) => f.path));
  return files.filter((f) => (root ? f.path.startsWith(root + '/') : true));
}

const isTemplate = (p: string) => /(^|\/)templates\//.test(p);
const isValues = (p: string) => /(^|\/)values([.-].+)?\.ya?ml$/.test(p);

function lineAt(text: string, idx: number): number {
  let n = 1;
  for (let i = 0; i < idx; i++) if (text.charCodeAt(i) === 10) n++;
  return n;
}

interface Ref { path: string[]; line: number; guarded: boolean }

export function valueRefs(text: string): Ref[] {
  const out: Ref[] = [];
  const clean = text.replace(/\{\{-?\s*\/\*[\s\S]*?\*\/\s*-?\}\}/g, (m) => m.replace(/[^\n]/g, ' '));
  const re = /\.Values((?:\.[A-Za-z_][\w-]*)+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(clean))) {
    const lineStart = clean.lastIndexOf('\n', m.index) + 1;
    const lineEnd = clean.indexOf('\n', m.index);
    const lineText = clean.slice(lineStart, lineEnd < 0 ? undefined : lineEnd);
    out.push({ path: m[1].slice(1).split('.'), line: lineAt(clean, m.index), guarded: /\b(default|if|with|hasKey|required|empty|kindIs)\b/.test(lineText) });
  }
  return out;
}

function resolve(values: any, path: string[]): 'ok' | 'missing' {
  let cur = values;
  for (const seg of path) {
    if (!isObj(cur)) return 'ok'; // scalar / list / null: can't tell
    if (Object.keys(cur).length === 0) return 'ok'; // free-form map ({})
    if (!(seg in cur)) return 'missing';
    cur = cur[seg];
  }
  return 'ok';
}

function mergedValues(files: SourceFile[]): any {
  const main = files.find((f) => /(^|\/)values\.ya?ml$/.test(f.path));
  if (!main) return {};
  const y = parseYaml(main.content).docs[0];
  return isObj(y?.data) ? y.data : {};
}

function definesIn(files: SourceFile[]): Map<string, { file: string; line: number }> {
  const defs = new Map<string, { file: string; line: number }>();
  for (const f of files) {
    if (!isTemplate(f.path)) continue;
    const re = /\{\{-?\s*(?:define|block)\s+"([^"]+)"/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(f.content))) defs.set(m[1], { file: f.path, line: lineAt(f.content, m.index) });
  }
  return defs;
}

function actionBalance(file: string, text: string): Diagnostic[] {
  const out: Diagnostic[] = [];
  const stack: { w: string; line: number }[] = [];
  const re = /\{\{-?\s*([\s\S]*?)\s*-?\}\}/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const body = m[1].trim();
    if (body.startsWith('/*')) continue;
    const word = /^(\w+)/.exec(body)?.[1] ?? '';
    const line = lineAt(text, m.index);
    if (['if', 'range', 'with', 'define', 'block'].includes(word)) stack.push({ w: word, line });
    else if (word === 'end') {
      if (!stack.pop()) out.push(diag(file, line, 'error', 'HLM030', '{{ end }} without a matching {{ if/range/with/define }}.'));
    }
  }
  for (const s of stack) out.push(diag(file, s.line, 'error', 'HLM031', `{{ ${s.w} }} is never closed with {{ end }}.`));
  return out;
}

export function lintHelm(file: SourceFile, scope: SourceFile[]): Diagnostic[] {
  const out: Diagnostic[] = [];
  const f = file.path;
  const base = basename(f);
  if (base === 'Chart.yaml') {
    const p = parseYaml(file.content);
    out.push(...yamlSyntaxDiagnostics(f, p));
    const y = p.docs[0];
    const d = y?.data;
    if (!isObj(d)) return out;
    if (!d.apiVersion) out.push(diag(f, 1, 'error', 'HLM001', 'Chart.yaml needs apiVersion (v2 for Helm 3).'));
    else if (d.apiVersion !== 'v2') out.push(diag(f, lineOfPath(y, ['apiVersion']), 'warning', 'HLM002', 'apiVersion v1 is Helm 2: use v2.'));
    if (!d.name) out.push(diag(f, 1, 'error', 'HLM003', 'Chart.yaml needs a name.'));
    if (!d.version) out.push(diag(f, 1, 'error', 'HLM004', 'Chart.yaml needs a version (SemVer).'));
    else if (!/^\d+\.\d+\.\d+([-+].+)?$/.test(str(d.version))) out.push(diag(f, lineOfPath(y, ['version']), 'error', 'HLM005', `version "${d.version}" is not SemVer.`));
    if (!d.appVersion) out.push(diag(f, 1, 'info', 'HLM006', 'appVersion is missing (version of the app being deployed).'));
    if (!d.description) out.push(diag(f, 1, 'info', 'HLM007', 'Add a description.'));
    asArray<any>(d.dependencies).forEach((dep, i) => {
      if (!dep?.version) out.push(diag(f, lineOfPath(y, ['dependencies', i]), 'warning', 'HLM008', `Dependency "${dep?.name}" has no version constraint.`));
      else if (/^[*x]$|latest/.test(str(dep.version))) out.push(diag(f, lineOfPath(y, ['dependencies', i]), 'warning', 'HLM008', `Dependency "${dep?.name}": pin a version range.`));
      if (!dep?.repository) out.push(diag(f, lineOfPath(y, ['dependencies', i]), 'info', 'HLM009', `Dependency "${dep?.name}" has no repository.`));
    });
    return out;
  }

  if (isValues(f)) {
    const p = parseYaml(file.content);
    out.push(...yamlSyntaxDiagnostics(f, p));
    const y = p.docs[0];
    const d = y?.data;
    if (!isObj(d)) return out;
    const walk = (o: any, path: string[]) => {
      if (!isObj(o)) return;
      for (const [k, v] of Object.entries(o)) {
        const p2 = [...path, k];
        const benign = /(Name|Ref|existingSecret|Enabled|enabled|create|Path|path)$/.test(k);
        if (typeof v === 'string' && looksLikeSecretName(k) && !benign && v && !isPlaceholderValue(v))
          out.push(diag(f, lineOfPath(y, p2), 'warning', 'HLM010', `"${p2.join('.')}" holds a literal secret: reference an existing Secret instead.`));
        if (k === 'tag' && v === 'latest') out.push(diag(f, lineOfPath(y, p2), 'warning', 'HLM011', 'image.tag "latest": pin a version (or leave empty to use appVersion).'));
        walk(v, p2);
      }
    };
    walk(d, []);
    if (/(^|\/)values\.ya?ml$/.test(f)) {
      if (!('resources' in d)) out.push(diag(f, 1, 'info', 'HLM012', 'No "resources" in values: expose requests/limits so users can tune them.'));
      if (!('securityContext' in d) && !('podSecurityContext' in d)) out.push(diag(f, 1, 'info', 'HLM013', 'No securityContext values: expose runAsNonRoot, readOnlyRootFilesystem…'));
    }
    return out;
  }

  if (isTemplate(f) || /\.tpl$/.test(f)) {
    const values = mergedValues(scope);
    const hasValues = scope.some((s) => /(^|\/)values\.ya?ml$/.test(s.path));
    out.push(...actionBalance(f, file.content));
    if (hasValues)
      for (const r of valueRefs(file.content)) {
        if (resolve(values, r.path) === 'missing')
          out.push(diag(f, r.line, r.guarded ? 'info' : 'warning', 'HLM020', `.Values.${r.path.join('.')} is not defined in values.yaml${r.guarded ? ' (guarded by default/if)' : ''}.`));
      }
    const defs = definesIn(scope);
    const re = /\{\{-?\s*(?:include|template)\s+"([^"]+)"/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(file.content))) {
      if (!defs.has(m[1])) out.push(diag(f, lineAt(file.content, m.index), 'error', 'HLM021', `Named template "${m[1]}" is not defined (missing _helpers.tpl entry?).`));
    }
    if (/default\s+"latest"/.test(file.content)) out.push(diag(f, lineAt(file.content, file.content.search(/default\s+"latest"/)), 'warning', 'HLM022', 'Defaulting the image tag to "latest" is not reproducible: default to .Chart.AppVersion.'));
    const priv = file.content.search(/privileged:\s*true/);
    if (priv >= 0) out.push(diag(f, lineAt(file.content, priv), 'error', 'HLM023', 'privileged: true container.'));
    const hn = file.content.search(/host(Network|PID|IPC):\s*true/);
    if (hn >= 0) out.push(diag(f, lineAt(file.content, hn), 'warning', 'HLM023', 'Host namespace sharing.'));
    const ns = file.content.search(/^\s*namespace:\s*(?!\{\{)\S+/m);
    if (ns >= 0) out.push(diag(f, lineAt(file.content, ns), 'info', 'HLM024', 'Do not hardcode the namespace: use {{ .Release.Namespace }} or leave it to helm --namespace.'));
    if (/kind:\s*(Deployment|StatefulSet|DaemonSet)/.test(file.content) && !/resources:/.test(file.content))
      out.push(diag(f, 1, 'info', 'HLM025', 'Workload without resources: wire .Values.resources through toYaml.'));
  }
  return out;
}

export function helmGraph(scope: SourceFile[]): Graph {
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  const chartFile = scope.find((s) => basename(s.path) === 'Chart.yaml');
  const values = mergedValues(scope);
  const valuesFile = scope.find((s) => /(^|\/)values\.ya?ml$/.test(s.path));
  const vy = valuesFile ? parseYaml(valuesFile.content).docs[0] : undefined;
  let chartName = 'chart';
  if (chartFile) {
    const cy = parseYaml(chartFile.content).docs[0];
    const d = isObj(cy?.data) ? cy.data : {};
    chartName = str(d.name) || chartName;
    nodes.push(mkNode({ id: 'chart', label: chartName, kind: 'Chart', category: 'config', file: chartFile.path, line: 1, meta: { version: str(d.version), appVersion: str(d.appVersion), type: str(d.type) || 'application', apiVersion: str(d.apiVersion) }, extra: chartFile.content }));
    asArray<any>(d.dependencies).forEach((dep, i) => {
      const id = `dep:${dep?.alias ?? dep?.name}`;
      nodes.push(mkNode({ id, label: str(dep?.alias ?? dep?.name), kind: 'subchart', category: 'external', file: chartFile.path, line: lineOfPath(cy, ['dependencies', i]), meta: { version: str(dep?.version), repository: str(dep?.repository), condition: str(dep?.condition) } }));
      edges.push(mkEdge(id, 'chart', { kind: 'depends', label: 'dependency' }));
    });
  }
  const topKeys = Object.keys(values);
  for (const k of topKeys) {
    const v = values[k];
    nodes.push(mkNode({ id: `val:${k}`, label: `.Values.${k}`, kind: 'values', category: 'config', file: valuesFile?.path, line: vy ? lineOfPath(vy, [k]) : 1, meta: { type: Array.isArray(v) ? 'list' : isObj(v) ? `map (${Object.keys(v).length})` : typeof v, value: isObj(v) || Array.isArray(v) ? '' : str(v) } }));
  }
  const defs = definesIn(scope);
  for (const [name, loc] of defs) nodes.push(mkNode({ id: `def:${name}`, label: name, kind: 'named template', category: 'other', file: loc.file, line: loc.line, meta: {} }));

  for (const f of scope) {
    if (!isTemplate(f.path) || /\.tpl$/.test(f.path)) continue;
    const kind = /^kind:\s*(\S+)/m.exec(f.content)?.[1] ?? 'template';
    const nameLine = /^\s*name:\s*(.+)$/m.exec(f.content)?.[1] ?? '';
    const id = `tpl:${f.path}`;
    nodes.push(mkNode({ id, label: basename(f.path), kind, category: kind === 'Service' || kind === 'Ingress' || kind === 'NetworkPolicy' ? 'network' : kind === 'Secret' || /Role|ServiceAccount/.test(kind) ? 'security' : kind === 'ConfigMap' ? 'config' : kind === 'PersistentVolumeClaim' ? 'storage' : 'compute', file: f.path, line: 1, meta: { name: nameLine.slice(0, 60) }, extra: f.content }));
    if (chartFile) edges.push(mkEdge('chart', id, { kind: 'flow' }));
    const used = new Set<string>();
    for (const r of valueRefs(f.content)) used.add(r.path[0]);
    for (const k of used) if (topKeys.includes(k)) edges.push(mkEdge(`val:${k}`, id, { kind: 'ref' }));
    const re = /\{\{-?\s*(?:include|template)\s+"([^"]+)"/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(f.content))) if (defs.has(m[1])) edges.push(mkEdge(`def:${m[1]}`, id, { kind: 'ref', dashed: true }));
  }
  for (const f of scope) {
    if (!/\.tpl$/.test(f.path)) continue;
    const used = new Set<string>();
    for (const r of valueRefs(f.content)) used.add(r.path[0]);
    const re = /\{\{-?\s*(?:define|block)\s+"([^"]+)"/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(f.content))) for (const k of used) if (topKeys.includes(k)) edges.push(mkEdge(`val:${k}`, `def:${m[1]}`, { kind: 'ref' }));
  }
  const liveIds = new Set(nodes.map((n) => n.id));
  return {
    title: chartName ? `Helm ${chartName}` : 'Helm',
    nodes,
    edges: dedupeEdges(edges.filter((e) => liveIds.has(e.source) && liveIds.has(e.target))),
    notes: [`${nodes.filter((n) => n.id.startsWith('tpl:')).length} template(s)`, `${topKeys.length} top-level value(s)`],
  };
}
