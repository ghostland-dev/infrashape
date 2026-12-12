import { detectKind } from './detect';
import type { Analysis, Diagnostic, FileKind, Graph, GraphEdge, GraphNode, SourceFile } from './types';
import { dirname, parseYaml, yamlSyntaxDiagnostics } from './util';
import { ansibleGraph, ansibleInventoryGraph, lintAnsible } from './parsers/ansible';
import { composeGraph, lintCompose } from './parsers/compose';
import { dockerfileGraph, lintDockerfile } from './parsers/dockerfile';
import { lintArgocd, argocdGraph } from './parsers/argocd';
import { githubGraph, gitlabGraph, lintGithub, lintGitlab } from './parsers/ci';
import { jenkinsGraph, lintJenkins } from './parsers/jenkins';
import { lintSql, sqlGraph } from './parsers/sql';
import { helmGraph, helmScope, lintHelm } from './parsers/helm';
import { kubernetesGraph, lintKubernetes } from './parsers/kubernetes';
import { lintTerraform, terraformGraph } from './parsers/terraform';

const EMPTY: Graph = { title: '', nodes: [], edges: [], notes: [] };

export function scopeFor(kind: FileKind, file: SourceFile, files: SourceFile[]): SourceFile[] {
  switch (kind) {
    case 'terraform': {
      const d = dirname(file.path);
      return files.filter((f) => detectKind(f.path, f.content) === 'terraform' && dirname(f.path) === d);
    }
    case 'kubernetes':
      return files.filter((f) => detectKind(f.path, f.content) === 'kubernetes');
    case 'argocd':
      return files.filter((f) => detectKind(f.path, f.content) === 'argocd');
    case 'helm-chart':
    case 'helm-values':
    case 'helm-template':
      return helmScope(files, file.path);
    default:
      return [file];
  }
}

export function lintFile(file: SourceFile, files: SourceFile[], kind = detectKind(file.path, file.content)): Diagnostic[] {
  const scope = scopeFor(kind, file, files);
  switch (kind) {
    case 'dockerfile':
      return lintDockerfile(file);
    case 'compose':
      return lintCompose(file);
    case 'kubernetes':
      return lintKubernetes(file, scope);
    case 'helm-chart':
    case 'helm-values':
    case 'helm-template':
      return lintHelm(file, scope);
    case 'terraform':
      return lintTerraform(file, scope);
    case 'ansible-playbook':
      return lintAnsible(file);
    case 'github-actions':
      return lintGithub(file);
    case 'gitlab-ci':
      return lintGitlab(file);
    case 'jenkins':
      return lintJenkins(file);
    case 'argocd':
      return lintArgocd(file);
    case 'sql':
      return lintSql(file);
    case 'ansible-inventory':
    case 'yaml':
      return /\.ya?ml$/.test(file.path) ? yamlSyntaxDiagnostics(file.path, parseYaml(file.content)) : [];
    default:
      return [];
  }
}

export function graphFor(file: SourceFile, files: SourceFile[], kind = detectKind(file.path, file.content)): Graph {
  const scope = scopeFor(kind, file, files);
  switch (kind) {
    case 'dockerfile':
      return dockerfileGraph(file);
    case 'compose':
      return composeGraph(file);
    case 'kubernetes':
      return kubernetesGraph(scope);
    case 'helm-chart':
    case 'helm-values':
    case 'helm-template':
      return helmGraph(scope);
    case 'terraform':
      return terraformGraph(scope);
    case 'ansible-playbook':
      return ansibleGraph(file);
    case 'ansible-inventory':
      return ansibleInventoryGraph(file);
    case 'github-actions':
      return githubGraph(file);
    case 'gitlab-ci':
      return gitlabGraph(file);
    case 'jenkins':
      return jenkinsGraph(file);
    case 'argocd':
      return argocdGraph(scope);
    case 'sql':
      return sqlGraph(file);
    default:
      return { ...EMPTY, notes: ['No diagram for this file type yet.'] };
  }
}

/** Analyse the whole workspace: graph for the active file, diagnostics for every file. */
export function analyze(files: SourceFile[], activePath: string): Analysis {
  const active = files.find((f) => f.path === activePath);
  const diagnostics: Diagnostic[] = [];
  for (const f of files) {
    try {
      diagnostics.push(...lintFile(f, files));
    } catch (e) {
      diagnostics.push({ file: f.path, line: 1, severity: 'error', rule: 'INTERNAL', message: `Analyzer crashed: ${(e as Error).message}` });
    }
  }
  if (!active) return { kind: 'unknown', graph: EMPTY, diagnostics };
  const kind = detectKind(active.path, active.content);
  let graph: Graph;
  try {
    graph = graphFor(active, files, kind);
  } catch (e) {
    graph = { ...EMPTY, notes: [`Could not build the diagram: ${(e as Error).message}`] };
  }
  return { kind, graph, diagnostics };
}

// ---------------------------------------------------------------------------
// Views and diff
// ---------------------------------------------------------------------------

/** Keep only the network topology: network objects and whatever is attached to them. */
export function networkView(g: Graph): Graph {
  const net = new Set(g.nodes.filter((n) => n.category === 'network').map((n) => n.id));
  const keep = new Set(net);
  for (const e of g.edges) {
    const s = g.nodes.find((n) => n.id === e.source);
    const t = g.nodes.find((n) => n.id === e.target);
    if (net.has(e.source) && t && ['compute', 'storage', 'external'].includes(t.category)) keep.add(e.target);
    if (net.has(e.target) && s && ['compute', 'storage', 'external'].includes(s.category)) keep.add(e.source);
  }
  for (const n of g.nodes) if (n.category === 'external' && n.kind === 'external') keep.add(n.id);
  const nodes = g.nodes.filter((n) => keep.has(n.id));
  return { ...g, title: g.title + ' (network)', nodes, edges: g.edges.filter((e) => keep.has(e.source) && keep.has(e.target)) };
}

export interface GraphDiff {
  added: Set<string>;
  changed: Set<string>;
  removed: GraphNode[];
  addedEdges: Set<string>;
  removedEdges: GraphEdge[];
}

export function diffGraphs(prev: Graph | null, next: Graph): GraphDiff {
  const d: GraphDiff = { added: new Set(), changed: new Set(), removed: [], addedEdges: new Set(), removedEdges: [] };
  if (!prev) return d;
  const pn = new Map(prev.nodes.map((n) => [n.id, n]));
  const nn = new Map(next.nodes.map((n) => [n.id, n]));
  for (const n of next.nodes) {
    const o = pn.get(n.id);
    if (!o) d.added.add(n.id);
    else if (o.sig !== n.sig) d.changed.add(n.id);
  }
  for (const n of prev.nodes) if (!nn.has(n.id)) d.removed.push(n);
  const pe = new Set(prev.edges.map((e) => e.id));
  const ne = new Set(next.edges.map((e) => e.id));
  for (const e of next.edges) if (!pe.has(e.id)) d.addedEdges.add(e.id);
  for (const e of prev.edges) if (!ne.has(e.id)) d.removedEdges.push(e);
  return d;
}

export function countBySeverity(d: Diagnostic[]) {
  return {
    error: d.filter((x) => x.severity === 'error').length,
    warning: d.filter((x) => x.severity === 'warning').length,
    info: d.filter((x) => x.severity === 'info').length,
  };
}
