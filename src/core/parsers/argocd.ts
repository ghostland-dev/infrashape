import type { Diagnostic, Graph, GraphNode, SourceFile } from '../types';
import { asArray, diag, isObj, lineOfPath, mkEdge, mkNode, parseYaml, str, yamlSyntaxDiagnostics } from '../util';
import type { YDoc } from '../util';

function docs(file: SourceFile): { y: YDoc; data: any }[] {
  return parseYaml(file.content).docs.filter((y) => isObj(y.data)).map((y) => ({ y, data: y.data }));
}

function appNodes(file: string, y: YDoc, data: any, nodes: GraphNode[], edges: ReturnType<typeof mkEdge>[]) {
  const name = str(data.metadata?.name) || 'application';
  const id = `app:${name}`;
  const spec = isObj(data.spec) ? data.spec : {};
  const source = isObj(spec.source) ? spec.source : {};
  const dest = isObj(spec.destination) ? spec.destination : {};
  nodes.push(mkNode({
    id,
    label: name,
    kind: str(data.kind) || 'Application',
    category: 'pipeline',
    file,
    line: lineOfPath(y, ['metadata', 'name']),
    meta: { project: str(spec.project), revision: str(source.targetRevision), path: str(source.path) },
  }));
  if (source.repoURL) {
    const sid = `repo:${source.repoURL}`;
    if (!nodes.some((n) => n.id === sid)) nodes.push(mkNode({ id: sid, label: str(source.repoURL), kind: 'repository', category: 'external', file, line: lineOfPath(y, ['spec', 'source', 'repoURL']), meta: {} }));
    edges.push(mkEdge(sid, id, { kind: 'flow', label: str(source.path) }));
  }
  if (dest.server || dest.name || dest.namespace) {
    const label = str(dest.namespace) || str(dest.name) || str(dest.server);
    const did = `dest:${label}`;
    if (!nodes.some((n) => n.id === did)) nodes.push(mkNode({ id: did, label, kind: 'destination', category: 'compute', file, line: lineOfPath(y, ['spec', 'destination']), meta: { server: str(dest.server) } }));
    edges.push(mkEdge(id, did, { kind: 'network' }));
  }
  if (spec.project) {
    const pid = `project:${spec.project}`;
    if (!nodes.some((n) => n.id === pid)) nodes.push(mkNode({ id: pid, label: str(spec.project), kind: 'project', category: 'security', file, line: lineOfPath(y, ['spec', 'project']), meta: {} }));
    edges.push(mkEdge(pid, id, { kind: 'ref' }));
  }
}

export function lintArgocd(file: SourceFile): Diagnostic[] {
  const parsed = parseYaml(file.content);
  const out: Diagnostic[] = [...yamlSyntaxDiagnostics(file.path, parsed)];
  for (const y of parsed.docs) {
    const data = y.data;
    if (!isObj(data)) continue;
    const kind = str(data.kind);
    const spec = isObj(data.spec) ? data.spec : {};
    const L = (...p: string[]) => lineOfPath(y, p);
    if (kind === 'Application' || kind === 'ApplicationSet') {
      const dest = isObj(spec.destination) ? spec.destination : isObj(spec.template?.spec?.destination) ? spec.template.spec.destination : {};
      const source = isObj(spec.source) ? spec.source : isObj(spec.template?.spec?.source) ? spec.template.spec.source : {};
      const project = str(spec.project || spec.template?.spec?.project);
      if (!dest.namespace) out.push(diag(file.path, L('spec', 'destination'), 'warning', 'ARGO001', `${kind} has no destination namespace.`));
      if (/^http:\/\//i.test(str(source.repoURL))) out.push(diag(file.path, L('spec', 'source', 'repoURL'), 'warning', 'ARGO010', 'Repository URL uses http. Use https or ssh.'));
      if (project === 'default') out.push(diag(file.path, L('spec', 'project'), 'info', 'ARGO020', 'Project "default" allows any source and destination. Use a dedicated AppProject.'));
      const automated = spec.syncPolicy?.automated ?? spec.template?.spec?.syncPolicy?.automated;
      if (isObj(automated) && automated.selfHeal !== true) out.push(diag(file.path, L('spec', 'syncPolicy'), 'info', 'ARGO002', 'Automated sync without selfHeal leaves cluster drift in place.'));
    }
    if (kind === 'AppProject') {
      const whitelist = asArray<any>(spec.clusterResourceWhitelist);
      if (whitelist.some((w) => w?.group === '*' && w?.kind === '*')) out.push(diag(file.path, L('spec', 'clusterResourceWhitelist'), 'warning', 'ARGO040', 'clusterResourceWhitelist allows every cluster-scoped kind.'));
    }
  }
  return out;
}

export function argocdGraph(scope: SourceFile[]): Graph {
  const nodes: GraphNode[] = [];
  const edges: ReturnType<typeof mkEdge>[] = [];
  for (const file of scope) {
    for (const { y, data } of docs(file)) {
      const kind = str(data.kind);
      if (kind === 'Application' || kind === 'ApplicationSet') appNodes(file.path, y, kind === 'ApplicationSet' && isObj(data.spec?.template) ? { ...data, spec: data.spec.template.spec, metadata: data.spec.template.metadata ?? data.metadata, kind: 'Application' } : data, nodes, edges);
      if (kind === 'AppProject') {
        const name = str(data.metadata?.name) || 'project';
        const id = `project:${name}`;
        if (!nodes.some((n) => n.id === id)) nodes.push(mkNode({ id, label: name, kind: 'AppProject', category: 'security', file: file.path, line: lineOfPath(y, ['metadata', 'name']), meta: {} }));
      }
    }
  }
  return { title: 'Argo CD', nodes, edges, notes: [`${nodes.filter((n) => n.kind === 'Application' || n.kind === 'ApplicationSet').length} application(s)`] };
}
