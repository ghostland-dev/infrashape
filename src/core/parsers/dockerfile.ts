import type { Diagnostic, Graph, GraphEdge, GraphNode, SourceFile } from '../types';
import { diag, mkEdge, mkNode, looksLikeSecretName } from '../util';

export interface Instr {
  cmd: string;
  args: string;
  line: number;
  endLine: number;
}

export interface Stage {
  index: number;
  name?: string;
  image: string;
  from: Instr;
  instrs: Instr[];
}

export function parseDockerfile(text: string): Instr[] {
  const lines = text.split(/\r?\n/);
  const out: Instr[] = [];
  let i = 0;
  while (i < lines.length) {
    const t = lines[i].trim();
    if (!t || t.startsWith('#')) {
      i++;
      continue;
    }
    const start = i;
    let buf = t;
    let end = i;
    while (buf.endsWith('\\') && end + 1 < lines.length) {
      buf = buf.slice(0, -1).trimEnd();
      end++;
      const nxt = lines[end].trim();
      if (nxt.startsWith('#')) {
        buf += ' \\';
        continue;
      }
      buf += ' ' + nxt;
    }
    const m = /^(\w+)\s*(.*)$/s.exec(buf);
    if (m) out.push({ cmd: m[1].toUpperCase(), args: m[2].trim(), line: start + 1, endLine: end + 1 });
    i = end + 1;
  }
  return out;
}

export function splitStages(instrs: Instr[]): { stages: Stage[]; globalArgs: Instr[] } {
  const stages: Stage[] = [];
  const globalArgs: Instr[] = [];
  for (const ins of instrs) {
    if (ins.cmd === 'FROM') {
      const m = /^(?:--\S+\s+)*(\S+)(?:\s+[Aa][Ss]\s+(\S+))?/.exec(ins.args);
      stages.push({ index: stages.length, name: m?.[2], image: m?.[1] ?? '', from: ins, instrs: [] });
    } else if (stages.length) stages[stages.length - 1].instrs.push(ins);
    else if (ins.cmd === 'ARG') globalArgs.push(ins);
  }
  return { stages, globalArgs };
}

const INSTALL_RE =
  /\b(npm (ci|install|i)\b|yarn( install)?\b|pnpm (i|install)\b|pip3? install|go mod download|composer install|bundle install|mvn |gradle |dotnet restore|cargo (build|fetch))/;

export function lintDockerfile(file: SourceFile): Diagnostic[] {
  const out: Diagnostic[] = [];
  const f = file.path;
  const instrs = parseDockerfile(file.content);
  const { stages } = splitStages(instrs);
  if (!stages.length && file.content.trim()) {
    out.push(diag(f, 1, 'error', 'DF001', 'A Dockerfile must start with a FROM instruction.'));
    return out;
  }
  const names = new Set(stages.map((s) => s.name?.toLowerCase()).filter(Boolean) as string[]);

  for (const st of stages) {
    const img = st.image;
    const isRef = names.has(img.toLowerCase()) || /^\d+$/.test(img);
    if (!isRef && img !== 'scratch' && !img.includes('$')) {
      if (img.endsWith(':latest')) {
        out.push(diag(f, st.from.line, 'warning', 'DF002', `Avoid ":latest" for "${img}": pin a version (or a digest) for reproducible builds.`));
      } else if (!img.includes(':') && !img.includes('@')) {
        out.push(diag(f, st.from.line, 'warning', 'DF002', `Image "${img}" has no tag: it defaults to ":latest". Pin a version.`));
      }
    }

    let copiedAll = false;
    let sawCmd = 0;
    let sawEntry = 0;
    for (const ins of st.instrs) {
      const a = ins.args;
      switch (ins.cmd) {
        case 'RUN': {
          if (/\bapt-get\s+install\b/.test(a)) {
            if (!/\s-y\b|--yes|-qq|--assume-yes/.test(a))
              out.push(diag(f, ins.line, 'error', 'DF010', 'apt-get install needs -y (non-interactive build).', ins.endLine));
            if (!/--no-install-recommends/.test(a))
              out.push(diag(f, ins.line, 'info', 'DF011', 'Use --no-install-recommends to keep the image small.', ins.endLine));
            if (!/rm\s+-rf\s+\/var\/lib\/apt\/lists/.test(a))
              out.push(diag(f, ins.line, 'info', 'DF012', 'Clean the apt cache in the same layer: rm -rf /var/lib/apt/lists/*', ins.endLine));
          }
          if (/\bapt-get\s+(dist-)?upgrade\b/.test(a))
            out.push(diag(f, ins.line, 'warning', 'DF013', 'Avoid apt-get upgrade: pin a fresh base image instead.', ins.endLine));
          if (/\bapk\s+add\b/.test(a) && !/--no-cache/.test(a))
            out.push(diag(f, ins.line, 'info', 'DF014', 'Use apk add --no-cache.', ins.endLine));
          if (/\bpip3?\s+install\b/.test(a) && !/--no-cache-dir/.test(a))
            out.push(diag(f, ins.line, 'info', 'DF015', 'Use pip install --no-cache-dir to avoid caching wheels in the layer.', ins.endLine));
          if (/(curl|wget)[^|;&]*\|\s*(sudo\s+)?(ba|z)?sh\b/.test(a))
            out.push(diag(f, ins.line, 'warning', 'DF016', 'Piping a download into a shell is unsafe: download, verify the checksum, then run.', ins.endLine));
          if (/\bsudo\b/.test(a))
            out.push(diag(f, ins.line, 'warning', 'DF017', 'Do not use sudo in a Dockerfile: switch USER instead.', ins.endLine));
          if (/chmod\s+(-R\s+)?0?777/.test(a))
            out.push(diag(f, ins.line, 'warning', 'DF018', 'chmod 777 is overly permissive.', ins.endLine));
          if (/^cd\s/.test(a))
            out.push(diag(f, ins.line, 'info', 'DF019', 'Use WORKDIR instead of "RUN cd".', ins.endLine));
          if (/\bnpm\s+install\b/.test(a) && !/--omit|--production/.test(a))
            out.push(diag(f, ins.line, 'info', 'DF020', 'Prefer "npm ci" for reproducible installs.', ins.endLine));
          if (copiedAll && INSTALL_RE.test(a)) {
            out.push(diag(f, ins.line, 'info', 'DF021', 'Copy only the dependency manifests before installing to benefit from layer caching.', ins.endLine));
            copiedAll = false;
          }
          break;
        }
        case 'COPY':
          if (/^(--\S+\s+)*\.\s+\S+/.test(a) && !/--from=/.test(a)) copiedAll = true;
          break;
        case 'ADD':
          if (!/^(https?:\/\/|git@)/.test(a.replace(/^--\S+\s+/g, '')) && !/\.(tar|tgz|gz|xz|bz2)\b/.test(a))
            out.push(diag(f, ins.line, 'info', 'DF030', 'Prefer COPY over ADD unless you need URL or archive extraction.'));
          break;
        case 'ENV':
        case 'ARG': {
          const m = /^([A-Za-z_][\w]*)(?:[= ]\s*(.*))?$/.exec(a);
          if (m && looksLikeSecretName(m[1])) {
            const hasVal = !!m[2] && !/^\$/.test(m[2]);
            if (ins.cmd === 'ENV' || hasVal)
              out.push(diag(f, ins.line, 'error', 'DF040', `"${m[1]}" looks like a secret baked into an image layer. Use BuildKit: RUN --mount=type=secret,id=...`));
            else
              out.push(diag(f, ins.line, 'warning', 'DF041', `ARG "${m[1]}" is visible in image history. Use a BuildKit secret mount.`));
          }
          break;
        }
        case 'EXPOSE':
          if (/\b22\b/.test(a)) out.push(diag(f, ins.line, 'warning', 'DF050', 'Exposing SSH (22) in a container is rarely needed.'));
          break;
        case 'WORKDIR':
          if (!/^(\/|\$|[A-Za-z]:)/.test(a)) out.push(diag(f, ins.line, 'info', 'DF051', 'Use an absolute path in WORKDIR.'));
          break;
        case 'MAINTAINER':
          out.push(diag(f, ins.line, 'info', 'DF052', 'MAINTAINER is deprecated: use LABEL org.opencontainers.image.authors.'));
          break;
        case 'CMD':
        case 'ENTRYPOINT':
          if (ins.cmd === 'CMD') sawCmd++;
          else sawEntry++;
          if (!a.startsWith('['))
            out.push(diag(f, ins.line, 'info', 'DF053', `Use the exec form (JSON array) for ${ins.cmd} so signals reach your process.`));
          break;
      }
    }
    if (sawCmd > 1) out.push(diag(f, st.from.line, 'warning', 'DF054', 'Several CMD in one stage: only the last one is used.'));
    if (sawEntry > 1) out.push(diag(f, st.from.line, 'warning', 'DF054', 'Several ENTRYPOINT in one stage: only the last one is used.'));
  }

  const last = stages[stages.length - 1];
  if (last && last.image !== 'scratch') {
    const users = last.instrs.filter((i) => i.cmd === 'USER');
    const u = users[users.length - 1]?.args.trim();
    if (!u || u === 'root' || u === '0' || u.startsWith('root:'))
      out.push(diag(f, last.from.line, 'warning', 'DF060', 'The final stage runs as root. Add a non-root USER.'));
    if (!last.instrs.some((i) => i.cmd === 'HEALTHCHECK') && last.instrs.some((i) => i.cmd === 'CMD' || i.cmd === 'ENTRYPOINT'))
      out.push(diag(f, last.from.line, 'info', 'DF061', 'No HEALTHCHECK defined (ignore if Kubernetes probes cover it).'));
  }
  return out;
}

export function dockerfileGraph(file: SourceFile): Graph {
  const instrs = parseDockerfile(file.content);
  const { stages } = splitStages(instrs);
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  const byName = new Map<string, Stage>();
  stages.forEach((s) => s.name && byName.set(s.name.toLowerCase(), s));
  const sid = (s: Stage) => `stage:${s.name ?? s.index}`;
  const seenImg = new Set<string>();

  stages.forEach((s, idx) => {
    const isFinal = idx === stages.length - 1;
    const last = (c: string) => [...s.instrs].reverse().find((i) => i.cmd === c)?.args;
    const counts = (c: string) => s.instrs.filter((i) => i.cmd === c).length;
    const expose = s.instrs.filter((i) => i.cmd === 'EXPOSE').map((i) => i.args).join(' ');
    const endLine = s.instrs.length ? s.instrs[s.instrs.length - 1].endLine : s.from.endLine;
    nodes.push(
      mkNode({
        id: sid(s),
        label: s.name ?? `stage ${s.index}`,
        kind: isFinal ? 'final stage' : 'build stage',
        category: 'compute',
        file: file.path,
        line: s.from.line,
        endLine,
        meta: {
          from: s.image,
          user: last('USER') ?? '',
          workdir: last('WORKDIR') ?? '',
          expose,
          entrypoint: last('ENTRYPOINT') ?? '',
          cmd: last('CMD') ?? '',
          healthcheck: counts('HEALTHCHECK') ? 'yes' : '',
          run: String(counts('RUN')),
          copy: String(counts('COPY') + counts('ADD')),
        },
        extra: s.instrs.map((i) => i.cmd + i.args).join('\n'),
      }),
    );
    const base = byName.get(s.image.toLowerCase());
    if (base && base !== s) edges.push(mkEdge(sid(base), sid(s), { label: 'FROM', kind: 'depends' }));
    else if (!base) {
      const id = `img:${s.image}`;
      if (!seenImg.has(id)) {
        seenImg.add(id);
        nodes.push(
          mkNode({ id, label: s.image, kind: 'base image', category: 'external', file: file.path, line: s.from.line, meta: {} }),
        );
      }
      edges.push(mkEdge(id, sid(s), { label: 'FROM', kind: 'depends' }));
    }
    for (const ins of s.instrs) {
      const m = /--from=(\S+)/.exec(ins.args);
      if (m && ins.cmd === 'COPY') {
        const src = byName.get(m[1].toLowerCase()) ?? (/^\d+$/.test(m[1]) ? stages[Number(m[1])] : undefined);
        if (src && src !== s) edges.push(mkEdge(sid(src), sid(s), { label: 'COPY --from', kind: 'data' }));
        else if (!src) {
          const id = `img:${m[1]}`;
          if (!seenImg.has(id)) {
            seenImg.add(id);
            nodes.push(mkNode({ id, label: m[1], kind: 'image', category: 'external', file: file.path, line: ins.line, meta: {} }));
          }
          edges.push(mkEdge(id, sid(s), { label: 'COPY --from', kind: 'data' }));
        }
      }
    }
  });
  const exposed = stages[stages.length - 1]?.instrs.filter((i) => i.cmd === 'EXPOSE').flatMap((i) => i.args.split(/\s+/)) ?? [];
  const notes = [`${stages.length} stage(s)`, exposed.length ? `exposes ${exposed.join(', ')}` : 'no EXPOSE'];
  return { title: 'Dockerfile', nodes, edges, notes };
}
