/**
 * A small, dependency-free HCL structure scanner.
 *
 * It is NOT a full HCL parser: it understands blocks, attributes, strings with
 * interpolation, heredocs and comments — which is everything needed to build an
 * architecture graph, check references and lint common mistakes.
 */

export interface HclItem {
  /** Block type ("resource", "variable"...) or "__attr" for an attribute. */
  type: string;
  /** Block labels, or [attributeName] for an attribute. */
  labels: string[];
  line: number;
  endLine: number;
  start: number;
  end: number;
  bodyStart: number;
  bodyEnd: number;
  /** Raw expression for attributes. */
  value?: string;
}

export interface HclDoc {
  /** Source with comments blanked out (same offsets / line numbers). */
  text: string;
  items: HclItem[];
  errors: { line: number; message: string }[];
  lineOf(offset: number): number;
}

const HEREDOC = /^<<-?([A-Za-z_]\w*)[ \t]*\r?\n/;

function skipInterp(s: string, i: number): number {
  let d = 1;
  while (i < s.length && d > 0) {
    const c = s[i];
    if (c === '"') {
      i = skipString(s, i);
      continue;
    }
    if (c === '{') d++;
    else if (c === '}') d--;
    i++;
  }
  return i;
}

function skipString(s: string, i: number): number {
  i++;
  while (i < s.length) {
    const c = s[i];
    if (c === '\\') {
      i += 2;
      continue;
    }
    if (c === '"') return i + 1;
    if (c === '\n') return i; // unterminated string: stop at end of line
    if ((c === '$' || c === '%') && s[i + 1] === '{') {
      i = skipInterp(s, i + 2);
      continue;
    }
    i++;
  }
  return i;
}

function skipHeredoc(s: string, i: number, m: RegExpExecArray): number {
  const delim = m[1];
  let pos = i + m[0].length;
  while (pos < s.length) {
    let e = s.indexOf('\n', pos);
    if (e < 0) e = s.length;
    if (s.slice(pos, e).trim() === delim) return e;
    pos = e + 1;
  }
  return s.length;
}

function heredocAt(s: string, i: number): RegExpExecArray | null {
  if (s[i] !== '<' || s[i + 1] !== '<') return null;
  return HEREDOC.exec(s.slice(i, i + 200));
}

export function blankComments(src: string): string {
  const parts: string[] = [];
  let i = 0;
  let last = 0;
  const n = src.length;
  const flush = (to: number) => {
    if (to > last) parts.push(src.slice(last, to));
  };
  while (i < n) {
    const c = src[i];
    if (c === '"') {
      i = skipString(src, i);
      continue;
    }
    if (c === '<') {
      const m = heredocAt(src, i);
      if (m) {
        i = skipHeredoc(src, i, m);
        continue;
      }
    }
    if (c === '#' || (c === '/' && src[i + 1] === '/')) {
      flush(i);
      let j = i;
      while (j < n && src[j] !== '\n') j++;
      parts.push(' '.repeat(j - i));
      i = last = j;
      continue;
    }
    if (c === '/' && src[i + 1] === '*') {
      flush(i);
      const end = src.indexOf('*/', i + 2);
      const j = end < 0 ? n : end + 2;
      parts.push(src.slice(i, j).replace(/[^\n]/g, ' '));
      i = last = j;
      continue;
    }
    i++;
  }
  flush(n);
  return parts.join('');
}

function matchBrace(t: string, i: number, to: number): number {
  let d = 0;
  while (i < to) {
    const c = t[i];
    if (c === '"') {
      i = skipString(t, i);
      continue;
    }
    if (c === '<') {
      const m = heredocAt(t, i);
      if (m) {
        i = skipHeredoc(t, i, m);
        continue;
      }
    }
    if (c === '{') d++;
    else if (c === '}') {
      d--;
      if (d === 0) return i;
    }
    i++;
  }
  return -1;
}

function readExpr(t: string, i: number, to: number): number {
  let d = 0;
  while (i < to) {
    const c = t[i];
    if (c === '"') {
      i = skipString(t, i);
      continue;
    }
    if (c === '<') {
      const m = heredocAt(t, i);
      if (m) {
        i = skipHeredoc(t, i, m);
        continue;
      }
    }
    if (c === '(' || c === '[' || c === '{') d++;
    else if (c === ')' || c === ']' || c === '}') d--;
    else if (c === '\n' && d <= 0) return i;
    i++;
  }
  return i;
}

function parseRange(
  text: string,
  from: number,
  to: number,
  lineOf: (o: number) => number,
  errors: { line: number; message: string }[],
): HclItem[] {
  const items: HclItem[] = [];
  let i = from;
  while (i < to) {
    while (i < to && /\s/.test(text[i])) i++;
    if (i >= to) break;
    const start = i;
    if (!/[A-Za-z_]/.test(text[i])) {
      errors.push({ line: lineOf(i), message: `Unexpected character '${text[i]}'` });
      while (i < to && text[i] !== '\n') i++;
      continue;
    }
    let j = i;
    while (j < to && /[\w-]/.test(text[j])) j++;
    const type = text.slice(i, j);
    i = j;
    const labels: string[] = [];
    let handled = false;
    while (i < to) {
      while (i < to && (text[i] === ' ' || text[i] === '\t')) i++;
      const c = text[i];
      if (c === '"') {
        const e = skipString(text, i);
        labels.push(text.slice(i + 1, e - 1));
        i = e;
        continue;
      }
      if (c !== undefined && /[A-Za-z_]/.test(c)) {
        let k = i;
        while (k < to && /[\w-]/.test(text[k])) k++;
        labels.push(text.slice(i, k));
        i = k;
        continue;
      }
      if (c === '{') {
        const close = matchBrace(text, i, to);
        if (close < 0) {
          errors.push({ line: lineOf(i), message: `Unclosed '{' in block "${type}"` });
          i = to;
        } else {
          items.push({
            type,
            labels,
            line: lineOf(start),
            endLine: lineOf(close),
            start,
            end: close + 1,
            bodyStart: i + 1,
            bodyEnd: close,
          });
          i = close + 1;
        }
        handled = true;
        break;
      }
      if (c === '=') {
        i++;
        const vs = i;
        const ve = readExpr(text, i, to);
        items.push({
          type: '__attr',
          labels: [type],
          line: lineOf(start),
          endLine: lineOf(Math.max(start, ve - 1)),
          start,
          end: ve,
          bodyStart: vs,
          bodyEnd: ve,
          value: text.slice(vs, ve).trim(),
        });
        i = ve;
        handled = true;
        break;
      }
      break;
    }
    if (!handled) {
      errors.push({ line: lineOf(start), message: `Cannot parse "${type}" (expected a block or an attribute)` });
      while (i < to && text[i] !== '\n') i++;
    }
  }
  return items;
}

export function parseHcl(source: string): HclDoc {
  const text = blankComments(source);
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === '\n') starts.push(i + 1);
  const lineOf = (o: number) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= o) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };
  const errors: { line: number; message: string }[] = [];
  const items = parseRange(text, 0, text.length, lineOf, errors);
  return { text, items, errors, lineOf };
}

export function childItems(doc: HclDoc, item: HclItem): HclItem[] {
  return parseRange(doc.text, item.bodyStart, item.bodyEnd, doc.lineOf, []);
}

export function unquote(v: string | undefined): string {
  if (v === undefined) return '';
  const m = /^"((?:\\.|[^"\\])*)"$/.exec(v.trim());
  return m ? m[1] : v.trim();
}

/** Attributes of a block as { name: rawValue } (strings are unquoted). */
export function attrsOf(doc: HclDoc, item: HclItem): Record<string, string> {
  const out: Record<string, string> = {};
  for (const c of childItems(doc, item)) if (c.type === '__attr') out[c.labels[0]] = unquote(c.value);
  return out;
}

export function bodyText(doc: HclDoc, item: HclItem): string {
  return doc.text.slice(item.bodyStart, item.bodyEnd);
}
