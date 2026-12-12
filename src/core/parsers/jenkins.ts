import type { Diagnostic, Graph, GraphEdge, GraphNode, SourceFile } from '../types';
import { diag, mkEdge, mkNode } from '../util';

function mask(content: string): string {
  const chars = content.split('');
  let i = 0;
  const blank = (from: number, to: number) => {
    for (let k = from; k < to; k++) if (chars[k] !== '\n') chars[k] = ' ';
  };
  while (i < chars.length) {
    if (chars[i] === '/' && chars[i + 1] === '/') {
      const start = i;
      while (i < chars.length && chars[i] !== '\n') i++;
      blank(start, i);
      continue;
    }
    if (chars[i] === '/' && chars[i + 1] === '*') {
      const start = i;
      i += 2;
      while (i < chars.length && !(chars[i] === '*' && chars[i + 1] === '/')) i++;
      i = Math.min(chars.length, i + 2);
      blank(start, i);
      continue;
    }
    const q = chars[i];
    if (q === "'" || q === '"') {
      const triple = chars[i + 1] === q && chars[i + 2] === q;
      const start = i;
      i += triple ? 3 : 1;
      if (triple) {
        while (i < chars.length && !(chars[i] === q && chars[i + 1] === q && chars[i + 2] === q)) i++;
        i = Math.min(chars.length, i + 3);
      } else {
        while (i < chars.length && chars[i] !== q && chars[i] !== '\n') {
          if (chars[i] === '\\') i += 2;
          else i++;
        }
        if (chars[i] === q) i++;
      }
      blank(start, i);
      continue;
    }
    i++;
  }
  return chars.join('');
}

function lineAt(content: string, index: number): number {
  return content.slice(0, Math.max(0, index)).split('\n').length;
}

interface Stage {
  name: string;
  index: number;
}

function stagesOf(content: string): Stage[] {
  const out: Stage[] = [];
  const re = /stage\s*\(\s*(?:'([^']*)'|"([^"]*)")\s*\)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(content))) {
    const line = content.slice(0, m.index).split('\n').pop() ?? '';
    if (/^\s*\/\//.test(line)) continue;
    out.push({ name: m[1] ?? m[2] ?? 'stage', index: m.index });
  }
  return out;
}

function shells(content: string): { body: string; index: number }[] {
  const out: { body: string; index: number }[] = [];
  const re = /\b(?:sh|bat|powershell)\b/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(content))) {
    let i = m.index + m[0].length;
    while (content[i] === ' ' || content[i] === '\t' || content[i] === '\n') i++;
    const q = content[i];
    if (q !== "'" && q !== '"') continue;
    const triple = content[i + 1] === q && content[i + 2] === q;
    const start = i + (triple ? 3 : 1);
    let end = start;
    if (triple) {
      end = content.indexOf(q + q + q, start);
      if (end < 0) end = content.length;
    } else {
      end = start;
      while (end < content.length && content[end] !== q && content[end] !== '\n') {
        if (content[end] === '\\') end++;
        end++;
      }
    }
    out.push({ body: content.slice(start, end), index: m.index });
  }
  return out;
}

export function lintJenkins(file: SourceFile): Diagnostic[] {
  const out: Diagnostic[] = [];
  const f = file.path;
  const masked = mask(file.content);
  const stages = stagesOf(file.content);
  if (/\bagent\s+any\b/.test(masked)) out.push(diag(f, lineAt(file.content, masked.search(/\bagent\s+any\b/)), 'info', 'JK001', 'agent any can run on any executor. Pin a label.'));
  if ((/\bpipeline\s*\{/.test(masked) || /\bnode\s*\{/.test(masked)) && !stages.length) out.push(diag(f, 1, 'warning', 'JK002', 'Pipeline has no stage().'));
  for (const sh of shells(file.content)) {
    const line = lineAt(file.content, sh.index);
    if (/(password|passwd|secret|token|api[_-]?key)\s*[:=]\s*['"]?[^$\s'{][^\s'"]{2,}/i.test(sh.body))
      out.push(diag(f, line, 'error', 'JK010', 'Secret written into a shell step. Use credentials() or withCredentials.'));
    if (/(curl|wget)[^|]*\|\s*(sudo\s+)?(ba|z)?sh\b/.test(sh.body)) out.push(diag(f, line, 'warning', 'JK011', 'Piping a download into a shell. Verify a checksum first.'));
    if (/\bsudo\b/.test(sh.body)) out.push(diag(f, line, 'warning', 'JK012', 'sudo inside a pipeline step widens the executor privileges.'));
    if (/:latest\b/.test(sh.body)) out.push(diag(f, line, 'warning', 'JK013', 'Image tag :latest will move. Pin a version.'));
  }
  return out;
}

export function jenkinsGraph(file: SourceFile): Graph {
  const f = file.path;
  const masked = mask(file.content);
  const stages = stagesOf(file.content);
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  const agent = masked.match(/\bagent\s+any\b|\bagent\s+none\b|\blabel\s+['"]([^'"]+)['"]/);
  const agentLabel = agent?.[1] || (/\bagent\s+any\b/.test(masked) ? 'any' : /\bagent\s+none\b/.test(masked) ? 'none' : '');
  if (agentLabel) {
    nodes.push(mkNode({ id: 'agent', label: agentLabel, kind: 'agent', category: 'compute', file: f, line: lineAt(file.content, agent?.index ?? 0), meta: {} }));
  }
  stages.forEach((s, i) => {
    const id = `stage:${i}:${s.name}`;
    nodes.push(mkNode({ id, label: s.name, kind: 'stage', category: 'pipeline', file: f, line: lineAt(file.content, s.index), meta: {} }));
    if (i === 0 && agentLabel) edges.push(mkEdge('agent', id, { kind: 'flow' }));
    if (i > 0) edges.push(mkEdge(`stage:${i - 1}:${stages[i - 1].name}`, id, { kind: 'flow' }));
  });
  return { title: 'Jenkins', nodes, edges, notes: [`${stages.length} stage(s)`] };
}
