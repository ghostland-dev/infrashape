import { collectK8s } from '../parsers/kubernetes';
import { parseYaml, isObj } from '../util';
import type { SourceFile } from '../types';
import { ansiblePlay, ansibleSchema, ansibleSnippets } from './schemas/ansible';
import { composeSchema } from './schemas/compose';
import { chartSchema, HELM_BUILTINS, HELM_CONTROL, HELM_FUNCS, valuesSnippets } from './schemas/helm';
import { githubSchema, gitlabRootSnippets, gitlabSchema, GH_ACTIONS } from './schemas/ci';
import { K8S_ROOT_SNIPPETS, k8sSchema } from './schemas/k8s';
import { hoverDockerfile, suggestDockerfile } from './dockerfile';
import { hoverTerraform, suggestTerraform } from './terraform';
import type { CompletionContext, SNode, Suggestion } from './types';
import { hoverYaml, suggestYaml } from './yamlEngine';
import { valueRefs } from '../parsers/helm';

export type { CompletionContext, Suggestion } from './types';

function safeData(text: string): any {
  try {
    return parseYaml(text).docs[0]?.data;
  } catch {
    return undefined;
  }
}

function keysOf(o: unknown): string[] {
  return isObj(o) ? Object.keys(o) : [];
}

/** Text of the YAML document the cursor is in (between `---` separators). */
function currentDoc(lines: string[], lineIdx: number): { text: string; startLine: number } {
  let s = lineIdx;
  while (s > 0 && !/^---/.test(lines[s - 1])) s--;
  let e = lineIdx;
  while (e < lines.length - 1 && !/^---/.test(lines[e + 1])) e++;
  return { text: lines.slice(s, e + 1).join('\n'), startLine: s };
}

function dynResolver(ctx: CompletionContext, lines: string[]): (name: string) => string[] {
  return (name) => {
    const data = safeData(ctx.text);
    const [ns, what] = name.split(':');
    if (ns === 'compose') {
      const sec = isObj(data) ? data[what] : undefined;
      return keysOf(sec);
    }
    if (ns === 'gh' && what === 'jobs') return isObj(data) ? keysOf(data.jobs) : [];
    if (ns === 'gl') {
      if (what === 'stages') return isObj(data) && Array.isArray(data.stages) ? data.stages.map(String) : ['build', 'test', 'deploy'];
      if (what === 'jobs') return isObj(data) ? Object.entries(data).filter(([k, v]) => isObj(v) && !['variables', 'default', 'workflow', 'cache'].includes(k)).map(([k]) => k) : [];
    }
    if (ns === 'k8s') {
      const files = ctx.files.map((f) => (f.path === ctx.path ? { ...f, content: ctx.text } : f));
      const objs = collectK8s(files);
      if (what === 'Workload') return objs.filter((o) => ['Deployment', 'StatefulSet', 'DaemonSet'].includes(o.kind)).map((o) => o.name);
      return [...new Set(objs.filter((o) => o.kind === what).map((o) => o.name))];
    }
    if (ns === 'ansible' && what === 'handlers') {
      const out: string[] = [];
      if (Array.isArray(data)) for (const p of data) if (isObj(p) && Array.isArray(p.handlers)) for (const h of p.handlers) if (isObj(h) && h.name) out.push(String(h.name));
      return out;
    }
    void lines;
    return [];
  };
}

function helmTemplateSuggestions(ctx: CompletionContext, prefix: string): Suggestion[] | null {
  const open = prefix.lastIndexOf('{{');
  if (open < 0 || prefix.indexOf('}}', open) >= 0) return null;
  const expr = prefix.slice(open + 2);
  const out: Suggestion[] = [];
  const valuesFile = ctx.files.find((f) => /(^|\/)values\.ya?ml$/.test(f.path));
  const values = valuesFile ? safeData(valuesFile.content) : undefined;
  const dotted = /(\.Values(?:\.[\w-]+)*)\.?([\w-]*)$/.exec(expr);
  if (dotted) {
    const segs = dotted[1].split('.').slice(2);
    let cur: any = values;
    for (const s of segs) cur = isObj(cur) ? cur[s] : undefined;
    return keysOf(cur).map((k) => ({ label: k, insertText: k, kind: 'reference' as const, priority: 9, wordOnly: true, detail: typeof (cur as any)[k] }));
  }
  const inc = /(include|template)\s+"([^"]*)$/.exec(expr);
  if (inc) {
    const names = new Set<string>();
    for (const f of ctx.files) for (const m of f.content.matchAll(/\{\{-?\s*(?:define|block)\s+"([^"]+)"/g)) names.add(m[1]);
    return [...names].map((n) => ({ label: n, insertText: n, kind: 'reference' as const }));
  }
  for (const b of HELM_BUILTINS) out.push({ label: b, insertText: b, kind: 'reference', priority: 6 });
  if (values) for (const k of keysOf(values)) out.push({ label: `.Values.${k}`, insertText: `.Values.${k}`, kind: 'reference', priority: 9 });
  for (const [f, d] of HELM_FUNCS) out.push({ label: f, insertText: f, kind: 'function', documentation: d || undefined, priority: 3 });
  for (const c of ['if', 'else', 'else if', 'end', 'range', 'with', 'define', 'include', 'template', 'toYaml']) out.push({ label: c, insertText: c, kind: 'keyword', priority: 4 });
  return out;
}

function k8sKindAt(lines: string[], lineIdx: number): string | undefined {
  const d = currentDoc(lines, lineIdx);
  return /^kind:\s*["']?(\w+)/m.exec(d.text)?.[1];
}

export function complete(ctx: CompletionContext): Suggestion[] {
  const lines = ctx.text.split('\n');
  const lineIdx = ctx.line - 1;
  const prefix = (lines[lineIdx] ?? '').slice(0, ctx.column - 1);
  const dyn = dynResolver(ctx, lines);
  const y = (root: SNode, rootSnippets?: { label: string; body: string; doc?: string }[]) => suggestYaml({ lines, lineIdx, col: ctx.column, root, dyn, rootSnippets });

  switch (ctx.kind) {
    case 'dockerfile':
      return suggestDockerfile(ctx.text, ctx.line, ctx.column);
    case 'terraform':
      return suggestTerraform(ctx.text, ctx.line, ctx.column, ctx.files, ctx.path);
    case 'compose':
      return y(composeSchema);
    case 'kubernetes': {
      const kind = k8sKindAt(lines, lineIdx);
      const doc = currentDoc(lines, lineIdx);
      const out = suggestYaml({ lines: doc.text.split('\n'), lineIdx: lineIdx - doc.startLine, col: ctx.column, root: k8sSchema(kind), dyn });
      if (!kind && /^[\w]*$/.test(prefix.trim()) && prefix.trim() === prefix) for (const s of K8S_ROOT_SNIPPETS) out.push({ label: s.label, insertText: s.body, snippet: true, kind: 'snippet', documentation: s.doc, priority: 1 });
      return out;
    }
    case 'github-actions': {
      const out = y(githubSchema);
      if (/^\s*-?\s*uses:\s*[^\s]*$/.test(prefix) || /^\s*uses:\s*[^\s]*$/.test(prefix)) for (const [a, d] of GH_ACTIONS) out.push({ label: a, insertText: a, kind: 'value', documentation: d, priority: 8 });
      return out;
    }
    case 'gitlab-ci':
      return y(gitlabSchema, gitlabRootSnippets);
    case 'ansible-playbook': {
      const root: SNode = { ...ansibleSchema, list: ansiblePlay };
      return y(root, [ansibleSnippets.play, ansibleSnippets.hardening]);
    }
    case 'helm-chart':
      return y(chartSchema);
    case 'helm-values':
      return y({ doc: 'values', any: {} }, valuesSnippets);
    case 'helm-template': {
      const t = helmTemplateSuggestions(ctx, prefix);
      if (t) return t;
      const kind = k8sKindAt(lines, lineIdx);
      const out = y(k8sSchema(kind));
      for (const c of HELM_CONTROL) out.push({ label: `{{ ${c.label} }}`, insertText: c.body, snippet: true, kind: 'snippet', priority: 1 });
      return out;
    }
    default:
      return [];
  }
}

export function hover(ctx: CompletionContext, word: string): string | undefined {
  const lines = ctx.text.split('\n');
  const lineIdx = ctx.line - 1;
  switch (ctx.kind) {
    case 'dockerfile':
      return hoverDockerfile(ctx.text, ctx.line, word);
    case 'terraform':
      return hoverTerraform(ctx.text, ctx.line, word);
    case 'compose':
      return hoverYaml(lines, lineIdx, composeSchema);
    case 'kubernetes': {
      const doc = currentDoc(lines, lineIdx);
      return hoverYaml(doc.text.split('\n'), lineIdx - doc.startLine, k8sSchema(k8sKindAt(lines, lineIdx)));
    }
    case 'github-actions':
      return hoverYaml(lines, lineIdx, githubSchema);
    case 'gitlab-ci':
      return hoverYaml(lines, lineIdx, gitlabSchema);
    case 'ansible-playbook':
      return hoverYaml(lines, lineIdx, ansibleSchema);
    case 'helm-chart':
      return hoverYaml(lines, lineIdx, chartSchema);
    default:
      return undefined;
  }
}

export { valueRefs };
export type { SourceFile };
