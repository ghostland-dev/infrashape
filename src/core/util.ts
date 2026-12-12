import { LineCounter, isMap, isScalar, isSeq, parseAllDocuments } from 'yaml';
import type { Document } from 'yaml';
import type { Category, Diagnostic, GraphEdge, GraphNode, Severity } from './types';

/** Small, fast, non-cryptographic string hash (djb2). */
export function hash(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

export function mkNode(
  p: Omit<GraphNode, 'sig' | 'meta'> & { meta?: Record<string, string>; extra?: string },
): GraphNode {
  const { extra, meta = {}, ...rest } = p;
  const clean: Record<string, string> = {};
  for (const [k, v] of Object.entries(meta)) if (v !== undefined && v !== '') clean[k] = v;
  return {
    ...rest,
    meta: clean,
    ...(extra ? { extra } : {}),
    sig: hash([rest.kind, rest.label, JSON.stringify(clean), extra ?? ''].join('|')),
  };
}

export function mkEdge(source: string, target: string, extra: Partial<GraphEdge> = {}): GraphEdge {
  return { id: `${source}→${target}${extra.label ? `:${extra.label}` : ''}`, source, target, ...extra };
}

export function diag(
  file: string,
  line: number,
  severity: Severity,
  rule: string,
  message: string,
  endLine?: number,
): Diagnostic {
  return { file, line: Math.max(1, line), endLine, severity, rule, message };
}

export function dedupeEdges(edges: GraphEdge[]): GraphEdge[] {
  const seen = new Set<string>();
  return edges.filter((e) => (seen.has(e.id) ? false : (seen.add(e.id), true)));
}

export function dirname(p: string): string {
  const i = p.replace(/\\/g, '/').lastIndexOf('/');
  return i < 0 ? '' : p.slice(0, i);
}
export function basename(p: string): string {
  return p.replace(/\\/g, '/').split('/').pop() ?? p;
}

export function asArray<T = unknown>(v: unknown): T[] {
  if (v === undefined || v === null) return [];
  return Array.isArray(v) ? (v as T[]) : [v as T];
}
export function isObj(v: unknown): v is Record<string, any> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
export function str(v: unknown): string {
  if (v === undefined || v === null) return '';
  return typeof v === 'object' ? JSON.stringify(v) : String(v);
}

// ---------------------------------------------------------------------------
// YAML with line numbers
// ---------------------------------------------------------------------------

export interface YDoc {
  doc: Document.Parsed;
  data: any;
  lc: LineCounter;
}

export interface YamlParse {
  docs: YDoc[];
  errors: { line: number; message: string }[];
}

export function parseYaml(content: string): YamlParse {
  const lc = new LineCounter();
  const errors: { line: number; message: string }[] = [];
  const docs: YDoc[] = [];
  try {
    const parsed = parseAllDocuments(content, { lineCounter: lc, prettyErrors: false, uniqueKeys: true, merge: true });
    for (const doc of Array.isArray(parsed) ? parsed : [parsed]) {
      for (const e of doc.errors) {
        errors.push({ line: e.linePos?.[0]?.line ?? 1, message: e.message.split('\n')[0] });
      }
      let data: any = null;
      try {
        data = doc.toJS({ maxAliasCount: 200 });
      } catch {
        data = null;
      }
      docs.push({ doc, data, lc });
    }
  } catch (e) {
    errors.push({ line: 1, message: String((e as Error).message) });
  }
  return { docs, errors };
}

/** Line (1-based) of the key at `path` inside a parsed YAML document. */
export function lineOfPath(y: YDoc, path: (string | number)[]): number {
  let node: any = y.doc.contents;
  let line = node?.range ? y.lc.linePos(node.range[0]).line : 1;
  for (const seg of path) {
    if (isMap(node)) {
      const pair = node.items.find((p) => isScalar(p.key) && String(p.key.value) === String(seg));
      if (!pair) break;
      const r = (pair.key as any).range;
      if (r) line = y.lc.linePos(r[0]).line;
      node = pair.value;
    } else if (isSeq(node)) {
      const item: any = node.items[Number(seg)];
      if (!item) break;
      if (item.range) line = y.lc.linePos(item.range[0]).line;
      node = item;
    } else break;
  }
  return line;
}

export function yamlSyntaxDiagnostics(file: string, p: YamlParse): Diagnostic[] {
  return p.errors.map((e) => diag(file, e.line, 'error', 'yaml-syntax', e.message));
}

const SECRET_NAME = /(pass(word|wd)?|secret|token|api[_-]?key|private[_-]?key|access[_-]?key|credential)/i;
export function looksLikeSecretName(name: string): boolean {
  // "DB_PASSWORD_FILE" points to a secret, it is not one.
  return SECRET_NAME.test(name) && !/(_file|_path|_name|_ref|_length|_enabled|_policy)$/i.test(name);
}
export function isPlaceholderValue(v: string): boolean {
  const s = v.trim();
  return (
    s === '' ||
    /^\$\{?[\w:.-]+\}?$/.test(s) || // ${VAR}
    /^\{\{.*\}\}$/.test(s) || // template
    /^<.*>$/.test(s) ||
    /^(changeme|change-me|todo|xxx+)$/i.test(s)
  );
}

export function networkCategory(c: Category): boolean {
  return c === 'network';
}
