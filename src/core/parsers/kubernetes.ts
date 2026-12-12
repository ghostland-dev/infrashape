import type { Diagnostic, Graph, GraphEdge, GraphNode, SourceFile, Category } from '../types';
import {
  asArray,
  dedupeEdges,
  diag,
  isObj,
  isPlaceholderValue,
  lineOfPath,
  looksLikeSecretName,
  mkEdge,
  mkNode,
  parseYaml,
  str,
  yamlSyntaxDiagnostics,
} from '../util';
import type { YDoc } from '../util';

export interface K8sObj {
  file: string;
  y: YDoc;
  obj: any;
  kind: string;
  name: string;
  ns: string;
  id: string;
  /** Path to this object inside its YAML document (for `kind: List`). */
  base: (string | number)[];
}

const WORKLOADS = new Set(['Deployment', 'StatefulSet', 'DaemonSet', 'ReplicaSet', 'Job', 'CronJob', 'Pod', 'ReplicationController']);

const DEPRECATED: Record<string, string> = {
  'extensions/v1beta1': 'apps/v1 or networking.k8s.io/v1',
  'apps/v1beta1': 'apps/v1',
  'apps/v1beta2': 'apps/v1',
  'networking.k8s.io/v1beta1': 'networking.k8s.io/v1',
  'batch/v1beta1': 'batch/v1',
  'policy/v1beta1': 'policy/v1',
  'rbac.authorization.k8s.io/v1beta1': 'rbac.authorization.k8s.io/v1',
  'autoscaling/v2beta1': 'autoscaling/v2',
  'autoscaling/v2beta2': 'autoscaling/v2',
};

export function podSpecPath(kind: string): string[] {
  if (kind === 'Pod') return ['spec'];
  if (kind === 'CronJob') return ['spec', 'jobTemplate', 'spec', 'template', 'spec'];
  return ['spec', 'template', 'spec'];
}
function dig(o: any, path: (string | number)[]): any {
  return path.reduce((a, k) => (a === undefined || a === null ? undefined : a[k]), o);
}
function podTemplateLabels(o: K8sObj): Record<string, string> {
  if (o.kind === 'Pod') return o.obj.metadata?.labels ?? {};
  if (o.kind === 'CronJob') return o.obj.spec?.jobTemplate?.spec?.template?.metadata?.labels ?? {};
  return o.obj.spec?.template?.metadata?.labels ?? {};
}

export function collectK8s(files: SourceFile[]): K8sObj[] {
  const out: K8sObj[] = [];
  for (const f of files) {
    const p = parseYaml(f.content);
    for (const y of p.docs) {
      const push = (obj: any, base: (string | number)[]) => {
        if (!isObj(obj) || !obj.kind) return;
        if (/^kustomize\.config\.k8s\.io/.test(str(obj.apiVersion))) return; // Kustomization is tooling config, not a cluster object
        const name = str(obj.metadata?.name) || str(obj.metadata?.generateName) || '(unnamed)';
        const ns = str(obj.metadata?.namespace) || 'default';
        out.push({ file: f.path, y, obj, kind: str(obj.kind), name, ns, id: `${obj.kind}/${ns}/${name}`, base });
      };
      if (isObj(y.data) && y.data.kind === 'List' && Array.isArray(y.data.items)) y.data.items.forEach((it: any, i: number) => push(it, ['items', i]));
      else push(y.data, []);
    }
  }
  return out;
}

function categoryOf(kind: string): Category {
  if (WORKLOADS.has(kind) || kind === 'HorizontalPodAutoscaler') return 'compute';
  if (['Service', 'Ingress', 'NetworkPolicy', 'Gateway', 'HTTPRoute', 'IngressRoute'].includes(kind)) return 'network';
  if (['PersistentVolumeClaim', 'PersistentVolume', 'StorageClass'].includes(kind)) return 'storage';
  if (['Secret', 'ServiceAccount', 'Role', 'ClusterRole', 'RoleBinding', 'ClusterRoleBinding', 'PodSecurityPolicy'].includes(kind)) return 'security';
  if (['ConfigMap', 'Namespace', 'ResourceQuota', 'LimitRange'].includes(kind)) return 'config';
  return 'other';
}

function subset(sel: Record<string, string> | undefined, labels: Record<string, string>): boolean {
  if (!isObj(sel) || !Object.keys(sel).length) return false;
  return Object.entries(sel).every(([k, v]) => str(labels[k]) === str(v));
}

function imagesOf(o: K8sObj): string[] {
  const spec = dig(o.obj, podSpecPath(o.kind));
  return [...asArray<any>(spec?.initContainers), ...asArray<any>(spec?.containers)].map((c) => str(c?.image)).filter(Boolean);
}

export function lintKubernetes(file: SourceFile, scope: SourceFile[]): Diagnostic[] {
  const out: Diagnostic[] = [];
  const f = file.path;
  const parsed = parseYaml(file.content);
  out.push(...yamlSyntaxDiagnostics(f, parsed));
  const all = collectK8s(scope);
  const mine = all.filter((o) => o.file === f);
  const has = (kind: string, name: string, ns: string) => all.some((o) => o.kind === kind && o.name === name && (o.ns === ns || !o.obj.metadata?.namespace));
  const workloads = all.filter((o) => WORKLOADS.has(o.kind));

  for (const o of mine) {
    const L = (path: (string | number)[] = []) => lineOfPath(o.y, [...o.base, ...path]);
    const { obj, kind } = o;
    if (!obj.apiVersion) out.push(diag(f, L(), 'error', 'K8S001', `${kind} has no apiVersion.`));
    else if (DEPRECATED[obj.apiVersion]) out.push(diag(f, L(['apiVersion']), 'error', 'K8S002', `apiVersion "${obj.apiVersion}" was removed: use ${DEPRECATED[obj.apiVersion]}.`));
    if (!obj.metadata?.name && !obj.metadata?.generateName) out.push(diag(f, L(['metadata']), 'error', 'K8S003', `${kind} has no metadata.name.`));
    if (!obj.metadata?.namespace && !['Namespace', 'ClusterRole', 'ClusterRoleBinding', 'PersistentVolume', 'StorageClass', 'CustomResourceDefinition'].includes(kind) && WORKLOADS.has(kind))
      out.push(diag(f, L(['metadata']), 'info', 'K8S004', 'No namespace set: the object lands in "default" (or whatever kubectl -n says).'));

    if (kind === 'Secret' && (obj.data || obj.stringData))
      out.push(diag(f, L(obj.data ? ['data'] : ['stringData']), 'warning', 'K8S005', 'Secret values committed in Git: use Sealed Secrets, External Secrets or SOPS.'));

    if (WORKLOADS.has(kind)) {
      const base = podSpecPath(kind);
      const spec = dig(obj, base);
      if (!isObj(spec)) {
        out.push(diag(f, L(), 'error', 'K8S010', `${kind} has no pod spec.`));
        continue;
      }
      if (kind === 'Deployment' || kind === 'StatefulSet' || kind === 'DaemonSet') {
        const sel = obj.spec?.selector?.matchLabels;
        const labels = podTemplateLabels(o);
        if (!sel) out.push(diag(f, L(['spec']), 'error', 'K8S011', `${kind} requires spec.selector.matchLabels.`));
        else if (!Object.entries(sel).every(([k, v]) => str(labels[k]) === str(v)))
          out.push(diag(f, L(['spec', 'selector']), 'error', 'K8S012', 'spec.selector.matchLabels does not match the pod template labels.'));
        if (kind === 'Deployment' && obj.spec?.replicas === 1) out.push(diag(f, L(['spec', 'replicas']), 'info', 'K8S013', 'Single replica: no high availability.'));
      }
      if (spec.hostNetwork) out.push(diag(f, L([...base, 'hostNetwork']), 'warning', 'K8S020', 'hostNetwork: true bypasses network isolation.'));
      if (spec.hostPID || spec.hostIPC) out.push(diag(f, L(base), 'warning', 'K8S020', 'hostPID/hostIPC expose host processes.'));
      asArray<any>(spec.volumes).forEach((v, i) => {
        if (v?.hostPath) out.push(diag(f, L([...base, 'volumes', i]), 'warning', 'K8S021', 'hostPath volume: ties the pod to a node and exposes the host filesystem.'));
        if (v?.persistentVolumeClaim?.claimName && !has('PersistentVolumeClaim', v.persistentVolumeClaim.claimName, o.ns) && all.some((x) => x.kind === 'PersistentVolumeClaim'))
          out.push(diag(f, L([...base, 'volumes', i]), 'info', 'K8S022', `PVC "${v.persistentVolumeClaim.claimName}" not found in the workspace.`));
        if (v?.configMap?.name && !has('ConfigMap', v.configMap.name, o.ns) && all.some((x) => x.kind === 'ConfigMap'))
          out.push(diag(f, L([...base, 'volumes', i]), 'info', 'K8S022', `ConfigMap "${v.configMap.name}" not found in the workspace.`));
      });
      const podSC = spec.securityContext ?? {};
      for (const key of ['containers', 'initContainers'] as const) {
        asArray<any>(spec[key]).forEach((c, i) => {
          const CL = (extra: (string | number)[] = []) => L([...base, key, i, ...extra]);
          const name = str(c?.name) || `#${i}`;
          const img = str(c?.image);
          if (!img) out.push(diag(f, CL(), 'error', 'K8S030', `Container "${name}" has no image.`));
          else if (img.endsWith(':latest')) out.push(diag(f, CL(['image']), 'warning', 'K8S031', `Container "${name}": avoid :latest, pin a version or digest.`));
          else if (!/[:@]/.test(img.split('/').pop() ?? '') && !img.includes('{{')) out.push(diag(f, CL(['image']), 'warning', 'K8S031', `Container "${name}": image "${img}" has no tag.`));
          const sc = c?.securityContext ?? {};
          if (sc.privileged === true) out.push(diag(f, CL(['securityContext']), 'error', 'K8S032', `Container "${name}" is privileged.`));
          if (sc.allowPrivilegeEscalation !== false) out.push(diag(f, CL(), 'info', 'K8S033', `Container "${name}": set securityContext.allowPrivilegeEscalation: false.`));
          if (!(sc.runAsNonRoot === true || podSC.runAsNonRoot === true || (sc.runAsUser ?? podSC.runAsUser) > 0))
            out.push(diag(f, CL(), 'warning', 'K8S034', `Container "${name}": set runAsNonRoot: true (or a non-zero runAsUser).`));
          if (sc.readOnlyRootFilesystem !== true) out.push(diag(f, CL(), 'info', 'K8S035', `Container "${name}": consider readOnlyRootFilesystem: true.`));
          if (key === 'containers') {
            if (!c?.resources?.limits || !c?.resources?.requests) out.push(diag(f, CL(), 'warning', 'K8S036', `Container "${name}": define resources.requests and resources.limits.`));
            if (kind !== 'Job' && kind !== 'CronJob') {
              if (!c?.livenessProbe) out.push(diag(f, CL(), 'info', 'K8S037', `Container "${name}": no livenessProbe.`));
              if (!c?.readinessProbe) out.push(diag(f, CL(), 'info', 'K8S037', `Container "${name}": no readinessProbe.`));
            }
          }
          asArray<any>(c?.env).forEach((e, j) => {
            if (e?.name && looksLikeSecretName(e.name) && typeof e.value === 'string' && !isPlaceholderValue(e.value))
              out.push(diag(f, CL(['env', j]), 'warning', 'K8S038', `Env "${e.name}" holds a literal secret: use valueFrom.secretKeyRef.`));
            const sk = e?.valueFrom?.secretKeyRef?.name;
            if (sk && !has('Secret', sk, o.ns) && all.some((x) => x.kind === 'Secret'))
              out.push(diag(f, CL(['env', j]), 'info', 'K8S022', `Secret "${sk}" not found in the workspace.`));
          });
        });
      }
    }

    if (kind === 'Service') {
      const sel = obj.spec?.selector;
      if (isObj(sel) && workloads.length && !workloads.some((w) => w.ns === o.ns && subset(sel, podTemplateLabels(w))))
        out.push(diag(f, L(['spec', 'selector']), 'warning', 'K8S040', `Service "${o.name}": no workload in the workspace matches this selector.`));
      if (obj.spec?.type === 'LoadBalancer') out.push(diag(f, L(['spec', 'type']), 'info', 'K8S041', 'Type LoadBalancer exposes the service publicly (cloud cost + attack surface).'));
    }
    if (kind === 'Ingress') {
      if (!asArray(obj.spec?.tls).length) out.push(diag(f, L(['spec']), 'warning', 'K8S042', 'Ingress without TLS.'));
      for (const svc of ingressBackends(obj))
        if (!has('Service', svc, o.ns) && all.some((x) => x.kind === 'Service'))
          out.push(diag(f, L(['spec', 'rules']), 'warning', 'K8S043', `Ingress backend Service "${svc}" not found in the workspace.`));
    }
    if (kind === 'ClusterRoleBinding' && asArray<any>(obj.roleRef ? [obj.roleRef] : []).some((r) => r.name === 'cluster-admin'))
      out.push(diag(f, L(['roleRef']), 'warning', 'K8S050', 'Binding to cluster-admin: grant the least privilege needed.'));
    if ((kind === 'Role' || kind === 'ClusterRole') && asArray<any>(obj.rules).some((r) => asArray(r.verbs).includes('*') || asArray(r.resources).includes('*')))
      out.push(diag(f, L(['rules']), 'warning', 'K8S051', 'Wildcard (*) in RBAC rules: list explicit verbs and resources.'));
  }
  return out;
}

function ingressBackends(obj: any): string[] {
  const names: string[] = [];
  const def = obj.spec?.defaultBackend?.service?.name ?? obj.spec?.backend?.serviceName;
  if (def) names.push(def);
  for (const r of asArray<any>(obj.spec?.rules))
    for (const p of asArray<any>(r?.http?.paths)) {
      const n = p?.backend?.service?.name ?? p?.backend?.serviceName;
      if (n) names.push(n);
    }
  return names;
}

export function kubernetesGraph(files: SourceFile[]): Graph {
  const objs = collectK8s(files);
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  const find = (kind: string, name: string, ns: string) => objs.find((o) => o.kind === kind && o.name === name && o.ns === ns);

  for (const o of objs) {
    const { obj, kind } = o;
    const L = lineOfPath(o.y, o.base);
    const meta: Record<string, string> = { namespace: o.ns, apiVersion: str(obj.apiVersion) };
    if (WORKLOADS.has(kind)) {
      meta.images = imagesOf(o).join(', ');
      meta.replicas = str(obj.spec?.replicas);
    }
    if (kind === 'Service') {
      meta.type = str(obj.spec?.type) || 'ClusterIP';
      meta.ports = asArray<any>(obj.spec?.ports).map((p) => `${p.port}${p.targetPort ? '→' + p.targetPort : ''}`).join(', ');
    }
    if (kind === 'Ingress') {
      meta.hosts = asArray<any>(obj.spec?.rules).map((r) => r.host).filter(Boolean).join(', ');
      meta.tls = asArray(obj.spec?.tls).length ? 'yes' : 'no';
    }
    if (kind === 'PersistentVolumeClaim') {
      meta.size = str(obj.spec?.resources?.requests?.storage);
      meta.access = asArray(obj.spec?.accessModes).join(', ');
    }
    if (kind === 'HorizontalPodAutoscaler') meta.range = `${obj.spec?.minReplicas ?? 1}–${obj.spec?.maxReplicas ?? '?'}`;
    nodes.push(mkNode({ id: o.id, label: o.name, kind, category: categoryOf(kind), file: o.file, line: L, group: o.ns, meta, extra: JSON.stringify(obj) }));
  }

  for (const o of objs) {
    const { obj, kind } = o;
    if (kind === 'Service' && isObj(obj.spec?.selector)) {
      for (const w of objs) if (WORKLOADS.has(w.kind) && w.ns === o.ns && subset(obj.spec.selector, podTemplateLabels(w)))
        edges.push(mkEdge(o.id, w.id, { kind: 'network', label: asArray<any>(obj.spec?.ports).map((p) => p.targetPort ?? p.port).join(',') }));
    }
    if (kind === 'Ingress') {
      for (const s of ingressBackends(obj)) {
        const svc = find('Service', s, o.ns);
        edges.push(mkEdge(o.id, svc ? svc.id : `Service/${o.ns}/${s}`, { kind: 'network' }));
        if (!svc && !nodes.some((n) => n.id === `Service/${o.ns}/${s}`))
          nodes.push(mkNode({ id: `Service/${o.ns}/${s}`, label: s, kind: 'Service (missing)', category: 'external', group: o.ns, meta: {} }));
      }
      for (const t of asArray<any>(obj.spec?.tls)) {
        const sec = t?.secretName && find('Secret', t.secretName, o.ns);
        if (sec) edges.push(mkEdge(sec.id, o.id, { kind: 'ref', label: 'tls' }));
      }
    }
    if (kind === 'HorizontalPodAutoscaler') {
      const t = obj.spec?.scaleTargetRef;
      const w = t && find(str(t.kind), str(t.name), o.ns);
      if (w) edges.push(mkEdge(o.id, w.id, { kind: 'depends', label: 'scales' }));
    }
    if (kind === 'NetworkPolicy') {
      for (const w of objs) if (WORKLOADS.has(w.kind) && w.ns === o.ns) {
        const sel = obj.spec?.podSelector?.matchLabels;
        if (!isObj(sel) || !Object.keys(sel).length ? !obj.spec?.podSelector?.matchExpressions : subset(sel, podTemplateLabels(w)))
          edges.push(mkEdge(o.id, w.id, { kind: 'network', label: 'policy', dashed: true }));
      }
    }
    if (kind === 'RoleBinding' || kind === 'ClusterRoleBinding') {
      const role = find(str(obj.roleRef?.kind), str(obj.roleRef?.name), o.ns) ?? objs.find((r) => r.kind === obj.roleRef?.kind && r.name === obj.roleRef?.name);
      if (role) edges.push(mkEdge(role.id, o.id, { kind: 'ref' }));
      for (const s of asArray<any>(obj.subjects)) {
        if (s?.kind === 'ServiceAccount') {
          const sa = find('ServiceAccount', str(s.name), str(s.namespace) || o.ns);
          if (sa) edges.push(mkEdge(o.id, sa.id, { kind: 'ref' }));
        }
      }
    }
    if (kind === 'PersistentVolumeClaim' && obj.spec?.volumeName) {
      const pv = objs.find((p) => p.kind === 'PersistentVolume' && p.name === obj.spec.volumeName);
      if (pv) edges.push(mkEdge(pv.id, o.id, { kind: 'data' }));
    }
    if (WORKLOADS.has(kind)) {
      const spec = dig(obj, podSpecPath(kind)) ?? {};
      const refs: [string, string, string?][] = [];
      for (const v of asArray<any>(spec.volumes)) {
        if (v?.configMap?.name) refs.push(['ConfigMap', v.configMap.name]);
        if (v?.secret?.secretName) refs.push(['Secret', v.secret.secretName]);
        if (v?.persistentVolumeClaim?.claimName) refs.push(['PersistentVolumeClaim', v.persistentVolumeClaim.claimName]);
      }
      for (const c of [...asArray<any>(spec.containers), ...asArray<any>(spec.initContainers)]) {
        for (const e of asArray<any>(c?.env)) {
          if (e?.valueFrom?.configMapKeyRef?.name) refs.push(['ConfigMap', e.valueFrom.configMapKeyRef.name]);
          if (e?.valueFrom?.secretKeyRef?.name) refs.push(['Secret', e.valueFrom.secretKeyRef.name]);
        }
        for (const ef of asArray<any>(c?.envFrom)) {
          if (ef?.configMapRef?.name) refs.push(['ConfigMap', ef.configMapRef.name]);
          if (ef?.secretRef?.name) refs.push(['Secret', ef.secretRef.name]);
        }
      }
      for (const [k, n] of refs) {
        const t = find(k, n, o.ns);
        if (t) edges.push(mkEdge(t.id, o.id, { kind: 'ref' }));
      }
      const sa = spec.serviceAccountName && find('ServiceAccount', spec.serviceAccountName, o.ns);
      if (sa) edges.push(mkEdge(sa.id, o.id, { kind: 'ref', label: 'runs as' }));
    }
  }
  const nsCount = new Set(objs.map((o) => o.ns)).size;
  return {
    title: 'Kubernetes',
    nodes,
    edges: dedupeEdges(edges),
    notes: [`${objs.length} object(s)`, `${nsCount} namespace(s)`],
  };
}
