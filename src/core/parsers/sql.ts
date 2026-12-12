import type { Diagnostic, Graph, GraphNode, SourceFile } from '../types';
import { diag, mkEdge, mkNode } from '../util';

interface Stmt {
  sql: string;
  line: number;
}

function statements(content: string): Stmt[] {
  const out: Stmt[] = [];
  let start = 0;
  let i = 0;
  let q: string | null = null;
  const push = (end: number) => {
    const sql = content.slice(start, end).trim();
    if (sql) out.push({ sql, line: content.slice(0, start).split('\n').length });
  };
  while (i < content.length) {
    const c = content[i];
    if (q) {
      if (c === q) q = null;
      i++;
      continue;
    }
    if (c === "'" || c === '"') {
      q = c;
      i++;
      continue;
    }
    if (c === '-' && content[i + 1] === '-') {
      const nl = content.indexOf('\n', i);
      i = nl < 0 ? content.length : nl;
      continue;
    }
    if (c === '/' && content[i + 1] === '*') {
      const end = content.indexOf('*/', i + 2);
      i = end < 0 ? content.length : end + 2;
      continue;
    }
    if (c === ';') {
      push(i);
      start = i + 1;
    }
    i++;
  }
  push(content.length);
  return out;
}

function ident(sql: string): string | undefined {
  const m = sql.match(/^(?:create\s+(?:or\s+replace\s+)?(?:temp(?:orary)?\s+)?)?(?:table|view)\s+(?:if\s+not\s+exists\s+)?(?:[\w"]+\.)?["']?([\w]+)["']?/i);
  return m?.[1];
}

export function lintSql(file: SourceFile): Diagnostic[] {
  const out: Diagnostic[] = [];
  for (const stmt of statements(file.content)) {
    if (/^create\s+(?:or\s+replace\s+)?(?:temp(?:orary)?\s+)?table\b/i.test(stmt.sql) && !/\bprimary\s+key\b/i.test(stmt.sql) && !/\bas\s+select\b/i.test(stmt.sql))
      out.push(diag(file.path, stmt.line, 'warning', 'SQL001', `Table "${ident(stmt.sql) ?? '?'}" has no PRIMARY KEY.`));
    if (/^create\s+(?:or\s+replace\s+)?view\b/i.test(stmt.sql) && /\bselect\s+\*/i.test(stmt.sql))
      out.push(diag(file.path, stmt.line, 'info', 'SQL020', `View "${ident(stmt.sql) ?? '?'}" uses SELECT *.`));
    if (/^create\s+user\b/i.test(stmt.sql) && /\b(identified\s+by|password)\s+['"][^'"]+['"]/i.test(stmt.sql))
      out.push(diag(file.path, stmt.line, 'error', 'SQL010', 'Database user is created with a password in the script.'));
    if (/^grant\s+all\b/i.test(stmt.sql)) out.push(diag(file.path, stmt.line, 'warning', 'SQL011', 'GRANT ALL gives every privilege. Grant only what the role needs.'));
  }
  return out;
}

export function sqlGraph(file: SourceFile): Graph {
  const nodes: GraphNode[] = [];
  const edges: ReturnType<typeof mkEdge>[] = [];
  const tables = new Set<string>();
  const add = (name: string, kind: string, category: 'storage' | 'config', line: number) => {
    const id = `${kind}:${name.toLowerCase()}`;
    if (!nodes.some((n) => n.id === id)) nodes.push(mkNode({ id, label: name, kind, category, file: file.path, line, meta: {} }));
    return id;
  };
  for (const stmt of statements(file.content)) {
    const table = stmt.sql.match(/^create\s+(?:or\s+replace\s+)?(?:temp(?:orary)?\s+)?table\s+(?:if\s+not\s+exists\s+)?(?:[\w"]+\.)?["']?([\w]+)["']?/i);
    if (table) {
      const id = add(table[1], 'table', 'storage', stmt.line);
      tables.add(table[1].toLowerCase());
      const fks = stmt.sql.matchAll(/references\s+(?:[\w"]+\.)?["']?([\w]+)["']?/gi);
      for (const fk of fks) {
        const target = add(fk[1], 'table', 'storage', stmt.line);
        edges.push(mkEdge(id, target, { kind: 'data', label: 'fk' }));
      }
    }
    const view = stmt.sql.match(/^create\s+(?:or\s+replace\s+)?view\s+(?:if\s+not\s+exists\s+)?(?:[\w"]+\.)?["']?([\w]+)["']?/i);
    if (view) {
      const id = add(view[1], 'view', 'config', stmt.line);
      const from = stmt.sql.matchAll(/\b(?:from|join)\s+(?:[\w"]+\.)?["']?([\w]+)["']?/gi);
      for (const src of from) if (src[1].toLowerCase() !== view[1].toLowerCase()) edges.push(mkEdge(add(src[1], 'table', 'storage', stmt.line), id, { kind: 'data' }));
    }
  }
  return { title: 'SQL', nodes, edges, notes: [`${tables.size} table(s)`] };
}
