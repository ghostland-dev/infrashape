import type { SNode, Suggestion } from './types';

export interface YamlPos {
  path: string[];
  mode: 'key' | 'value' | 'item';
  key?: string;
  isDash: boolean;
  keyIndent: number;
  /** Text already typed in the value / item. */
  typed: string;
}

const KEY_LINE = /^(\s*)(-\s+)?(["']?[\w./@${}-]+["']?)\s*:(\s|$)/;

function ancestors(lines: string[], from: number, limitInit: number): string[] {
  const path: string[] = [];
  let limit = limitInit;
  for (let i = from - 1; i >= 0 && limit > 0; i--) {
    const l = lines[i];
    if (!l.trim() || /^\s*#/.test(l)) continue;
    if (/^---/.test(l)) break;
    const m = KEY_LINE.exec(l);
    if (!m) continue;
    const lead = m[1].length;
    const ki = lead + (m[2] ? m[2].length : 0);
    if (ki < limit) {
      path.unshift(m[3].replace(/["']/g, ''));
      limit = m[2] ? lead + 1 : ki;
    }
  }
  return path;
}

export function yamlPosition(lines: string[], lineIdx: number, col: number): YamlPos {
  const prefix = (lines[lineIdx] ?? '').slice(0, col - 1);
  const leading = prefix.length - prefix.trimStart().length;
  const isDash = /^\s*-(\s|$)/.test(prefix);
  const rest = isDash ? prefix.replace(/^\s*-\s?/, '') : prefix.trimStart();
  const restLead = rest.length - rest.trimStart().length;
  const keyIndent = isDash ? prefix.length - rest.length + restLead : leading;
  const body = rest.trimStart();
  const kv = /^(["']?[\w./@${}-]+["']?)\s*:\s*(.*)$/.exec(body);
  if (kv) {
    const key = kv[1].replace(/["']/g, '');
    return { path: [...ancestors(lines, lineIdx, keyIndent), key], mode: 'value', key, isDash, keyIndent, typed: kv[2] };
  }
  if (isDash) return { path: ancestors(lines, lineIdx, leading + 1), mode: 'item', isDash, keyIndent, typed: body };
  return { path: ancestors(lines, lineIdx, keyIndent), mode: 'key', isDash, keyIndent, typed: body };
}

export function child(node: SNode | undefined, seg: string): SNode | undefined {
  if (!node) return undefined;
  const own = node.keys?.[seg] ?? node.any;
  if (own) return own;
  const item = node.list;
  return item ? item.keys?.[seg] ?? item.any : undefined;
}

export function resolve(root: SNode, path: string[]): SNode | undefined {
  let n: SNode | undefined = root;
  for (const seg of path) {
    n = child(n, seg);
    if (!n) return undefined;
  }
  return n;
}

/** Keys already present in the mapping the cursor is in. */
export function siblingKeys(lines: string[], lineIdx: number, keyIndent: number): Set<string> {
  const out = new Set<string>();
  for (let i = lineIdx - 1; i >= 0; i--) {
    const l = lines[i];
    if (!l.trim() || /^\s*#/.test(l)) continue;
    if (/^---/.test(l)) break;
    const lead = l.length - l.trimStart().length;
    const m = KEY_LINE.exec(l);
    if (m) {
      const ki = m[1].length + (m[2] ? m[2].length : 0);
      if (ki === keyIndent) {
        out.add(m[3].replace(/["']/g, ''));
        if (m[2]) break;
        continue;
      }
      if (ki < keyIndent) break;
    } else if (lead < keyIndent && !/^\s*-\s/.test(l)) break;
  }
  for (let i = lineIdx + 1; i < lines.length; i++) {
    const l = lines[i];
    if (!l.trim() || /^\s*#/.test(l)) continue;
    if (/^---/.test(l)) break;
    const lead = l.length - l.trimStart().length;
    const m = KEY_LINE.exec(l);
    if (m) {
      const ki = m[1].length + (m[2] ? m[2].length : 0);
      if (m[2] && ki === keyIndent) break; // next list item
      if (ki === keyIndent) out.add(m[3].replace(/["']/g, ''));
      else if (ki < keyIndent) break;
    } else if (lead < keyIndent) break;
  }
  return out;
}

export function keySnippet(key: string, n: SNode): string {
  if (n.snippet) return n.snippet;
  if (n.enum && n.enum.length <= 10 && !n.keys && !n.list) return `${key}: \${1|${n.enum.join(',')}|}`;
  if (n.type === 'bool') return `${key}: \${1|true,false|}`;
  if (n.list) return `${key}:\n  - $0`;
  if (n.keys || n.any) return `${key}:\n  $0`;
  return `${key}: $0`;
}

export function valueOptions(n: SNode | undefined, dynVals: (name: string) => string[]): { label: string; doc?: string }[] {
  if (!n) return [];
  const out: { label: string; doc?: string }[] = [];
  const src = n.list && !n.enum && !n.examples && !n.dyn ? n.list : n;
  if (src.enum) out.push(...src.enum.map((e) => ({ label: e })));
  if (src.type === 'bool') out.push({ label: 'true' }, { label: 'false' });
  if (src.examples) out.push(...src.examples.map((e) => ({ label: e })));
  const d = src.dyn ?? n.dyn;
  if (d) out.push(...dynVals(d).map((e) => ({ label: e })));
  return out;
}

function adaptForDash(body: string): string {
  if (!body.startsWith('- ')) return body;
  const [first, ...more] = body.slice(2).split('\n');
  return [first, ...more.map((l) => '  ' + l)].join('\n');
}

export function suggestYaml(opts: {
  lines: string[];
  lineIdx: number;
  col: number;
  root: SNode;
  dyn: (name: string) => string[];
  rootSnippets?: { label: string; body: string; doc?: string }[];
}): Suggestion[] {
  const { lines, lineIdx, col, root, dyn, rootSnippets } = opts;
  const pos = yamlPosition(lines, lineIdx, col);
  const out: Suggestion[] = [];
  const node = resolve(root, pos.path);

  const pushKeys = (n: SNode | undefined, exclude: Set<string>) => {
    if (!n) return;
    const keys = { ...(n.keys ?? {}), ...(n.list?.keys ?? {}) };
    for (const [k, v] of Object.entries(keys)) {
      if (exclude.has(k)) continue;
      out.push({ label: k, insertText: keySnippet(k, v), snippet: true, kind: 'property', detail: v.type ?? (v.list ? 'list' : v.keys || v.any ? 'map' : v.enum ? 'enum' : undefined), documentation: v.doc, priority: 5 });
    }
    const snips = [...(n.snippets ?? []), ...(n.list?.snippets ?? [])];
    for (const s of snips) out.push({ label: s.label, insertText: pos.isDash ? adaptForDash(s.body) : s.body, snippet: true, kind: 'snippet', documentation: s.doc, priority: 1 });
  };

  if (pos.mode === 'value') {
    for (const v of valueOptions(node, dyn)) out.push({ label: v.label, insertText: v.label, kind: 'value', documentation: v.doc, priority: 5 });
    return out;
  }
  if (pos.mode === 'item') {
    for (const v of valueOptions(node, dyn)) out.push({ label: v.label, insertText: v.label, kind: 'value', priority: 5 });
    pushKeys(node?.list ? { keys: node.list.keys, any: node.list.any } : undefined, siblingKeys(lines, lineIdx, pos.keyIndent));
    for (const s of node?.snippets ?? []) out.push({ label: s.label, insertText: adaptForDash(s.body), snippet: true, kind: 'snippet', documentation: s.doc, priority: 1 });
    if (!pos.path.length && root.list) pushKeys(root.list, siblingKeys(lines, lineIdx, pos.keyIndent));
    return out;
  }
  // key mode
  const exclude = siblingKeys(lines, lineIdx, pos.keyIndent);
  if (!pos.path.length) {
    pushKeys(root.keys ? root : undefined, exclude);
    if (root.list && !pos.isDash) for (const s of rootSnippets ?? []) out.push({ label: s.label, insertText: s.body, snippet: true, kind: 'snippet', documentation: s.doc, priority: 1 });
    if (root.list) pushKeys(root.list, exclude);
    if (root.any && !root.keys) for (const s of rootSnippets ?? []) out.push({ label: s.label, insertText: s.body, snippet: true, kind: 'snippet', documentation: s.doc, priority: 1 });
    if (root.keys) for (const s of rootSnippets ?? []) out.push({ label: s.label, insertText: s.body, snippet: true, kind: 'snippet', documentation: s.doc, priority: 1 });
    if (root.any) pushKeys({ keys: {}, any: root.any }, exclude);
    return out;
  }
  pushKeys(node, exclude);
  if (node?.any && node.any.dyn) for (const v of dyn(node.any.dyn)) out.push({ label: v, insertText: `${v}:`, kind: 'reference' });
  return out;
}

export function hoverYaml(lines: string[], lineIdx: number, root: SNode): string | undefined {
  const l = lines[lineIdx] ?? '';
  const m = KEY_LINE.exec(l);
  if (!m) return undefined;
  const lead = m[1].length;
  const ki = lead + (m[2] ? m[2].length : 0);
  const key = m[3].replace(/["']/g, '');
  const path = [...ancestors(lines, lineIdx, ki), key];
  const n = resolve(root, path);
  if (!n?.doc) return undefined;
  const kind = n.type ?? (n.list ? 'list' : n.keys || n.any ? 'map' : n.enum ? 'enum' : '');
  return `**${key}**${kind ? ` _(${kind})_` : ''}\n\n${n.doc}${n.enum ? `\n\nValues: ${n.enum.map((e) => '`' + e + '`').join(', ')}` : ''}`;
}
