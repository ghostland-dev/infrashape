import type { SNode } from '../types';
import { bool, en, free, int, list, map, str, strs } from '../dsl';

const probe = (doc: string): SNode =>
  map(doc, {
    httpGet: map('HTTP probe.', { path: str('', { examples: ['/healthz', '/ready'] }), port: str(''), scheme: en('', ['HTTP', 'HTTPS']) }),
    tcpSocket: map('TCP probe.', { port: str('') }),
    exec: map('Command probe.', { command: strs('') }),
    grpc: map('gRPC probe.', { port: int('') }),
    initialDelaySeconds: int(''),
    periodSeconds: int(''),
    timeoutSeconds: int(''),
    successThreshold: int(''),
    failureThreshold: int(''),
  });

const securityContext = map('Security settings for the container.', {
  runAsNonRoot: bool('Refuse to start as root (recommended).'),
  runAsUser: int(''),
  runAsGroup: int(''),
  readOnlyRootFilesystem: bool('Recommended.'),
  allowPrivilegeEscalation: bool('Set to false.'),
  privileged: bool('Avoid.'),
  capabilities: map('Linux capabilities.', { drop: strs('Use [ALL].', { snippet: 'drop:\n  - ALL' }), add: strs('') }),
  seccompProfile: map('', { type: en('', ['RuntimeDefault', 'Localhost', 'Unconfined']) }),
});

const resources = map('CPU/memory requests and limits.', {
  requests: map('Guaranteed.', { cpu: str('', { examples: ['100m', '250m', '1'] }), memory: str('', { examples: ['128Mi', '256Mi', '1Gi'] }), 'ephemeral-storage': str('') }),
  limits: map('Maximum.', { cpu: str('', { examples: ['500m', '1'] }), memory: str('', { examples: ['256Mi', '512Mi', '1Gi'] }), 'ephemeral-storage': str('') }),
});

const container: SNode = map('A container.', {
  name: str('Container name.'),
  image: str('Image, with an explicit tag or digest.', { examples: ['nginx:1.27-alpine'] }),
  imagePullPolicy: en('', ['IfNotPresent', 'Always', 'Never']),
  command: strs('Override ENTRYPOINT.'),
  args: strs('Override CMD.'),
  workingDir: str(''),
  ports: list('Container ports.', map('', { containerPort: int('Port the app listens on.'), name: str(''), protocol: en('', ['TCP', 'UDP', 'SCTP']) })),
  env: list('Environment variables.', map('', {
    name: str(''),
    value: str(''),
    valueFrom: map('', {
      secretKeyRef: map('', { name: str('Secret name.', { dyn: 'k8s:Secret' }), key: str('') }),
      configMapKeyRef: map('', { name: str('ConfigMap name.', { dyn: 'k8s:ConfigMap' }), key: str('') }),
      fieldRef: map('', { fieldPath: str('', { examples: ['metadata.name', 'metadata.namespace', 'status.podIP'] }) }),
    }),
  })),
  envFrom: list('Import all keys from a ConfigMap/Secret.', map('', { configMapRef: map('', { name: str('', { dyn: 'k8s:ConfigMap' }) }), secretRef: map('', { name: str('', { dyn: 'k8s:Secret' }) }), prefix: str('') })),
  resources,
  livenessProbe: probe('Restart the container when this fails.'),
  readinessProbe: probe('Receive traffic only when this succeeds.'),
  startupProbe: probe('For slow-starting apps.'),
  securityContext,
  volumeMounts: list('Mount volumes.', map('', { name: str('Volume name.'), mountPath: str(''), subPath: str(''), readOnly: bool('') })),
  lifecycle: map('', { preStop: map('', { exec: map('', { command: strs('') }) }), postStart: map('', { exec: map('', { command: strs('') }) }) }),
});

const podSpec: SNode = map('Pod specification.', {
  containers: list('Containers of the pod.', container.keys ? container : {}),
  initContainers: list('Run to completion before the app containers.', container),
  serviceAccountName: str('', { dyn: 'k8s:ServiceAccount' }),
  automountServiceAccountToken: bool('Set false when the API is not needed.'),
  volumes: list('Volumes available to containers.', map('', {
    name: str(''),
    configMap: map('', { name: str('', { dyn: 'k8s:ConfigMap' }), items: list('', map('', { key: str(''), path: str('') })) }),
    secret: map('', { secretName: str('', { dyn: 'k8s:Secret' }) }),
    persistentVolumeClaim: map('', { claimName: str('', { dyn: 'k8s:PersistentVolumeClaim' }), readOnly: bool('') }),
    emptyDir: map('', { medium: en('', ['Memory']), sizeLimit: str('') }),
    hostPath: map('Avoid in production.', { path: str(''), type: str('') }),
  })),
  nodeSelector: free('Schedule on labelled nodes.'),
  tolerations: list('', map('', { key: str(''), operator: en('', ['Equal', 'Exists']), value: str(''), effect: en('', ['NoSchedule', 'PreferNoSchedule', 'NoExecute']) })),
  affinity: map('', { podAntiAffinity: free(''), podAffinity: free(''), nodeAffinity: free('') }),
  topologySpreadConstraints: list('Spread pods across zones/nodes.', map('', { maxSkew: int(''), topologyKey: str('', { examples: ['topology.kubernetes.io/zone', 'kubernetes.io/hostname'] }), whenUnsatisfiable: en('', ['DoNotSchedule', 'ScheduleAnyway']), labelSelector: map('', { matchLabels: free('') }) })),
  securityContext: map('Pod-level security.', { runAsNonRoot: bool(''), runAsUser: int(''), runAsGroup: int(''), fsGroup: int(''), seccompProfile: map('', { type: en('', ['RuntimeDefault', 'Localhost', 'Unconfined']) }) }),
  restartPolicy: en('', ['Always', 'OnFailure', 'Never']),
  terminationGracePeriodSeconds: int(''),
  imagePullSecrets: list('', map('', { name: str('') })),
  hostNetwork: bool('Avoid.'),
  priorityClassName: str(''),
  dnsPolicy: str(''),
});

const metadata = map('Object metadata.', {
  name: str('Object name.'),
  namespace: str('Namespace.'),
  labels: free('Key/value labels (app.kubernetes.io/name …).'),
  annotations: free('Non-identifying metadata.'),
});

const selector = map('Label selector.', { matchLabels: free('Labels that must match.') });
const template = map('Pod template.', { metadata, spec: podSpec });

const workloadSpec = (extra: Record<string, SNode> = {}): SNode =>
  map('Workload spec.', { replicas: int('Number of pods.'), selector, template, revisionHistoryLimit: int(''), minReadySeconds: int(''), ...extra });

const port = map('', { name: str(''), port: int('Port exposed by the Service.'), targetPort: str('Port on the pods.'), protocol: en('', ['TCP', 'UDP', 'SCTP']), nodePort: int('') });
const ingressBackend = map('', { service: map('', { name: str('Service name.', { dyn: 'k8s:Service' }), port: map('', { number: int(''), name: str('') }) }) });

const bySchema: Record<string, Record<string, SNode>> = {
  Deployment: { spec: workloadSpec({ strategy: map('', { type: en('', ['RollingUpdate', 'Recreate']), rollingUpdate: map('', { maxSurge: str(''), maxUnavailable: str('') }) }) }) },
  StatefulSet: { spec: workloadSpec({ serviceName: str('Headless Service name.', { dyn: 'k8s:Service' }), volumeClaimTemplates: list('', map('', { metadata, spec: map('', { accessModes: strs(''), resources: map('', { requests: map('', { storage: str('') }) }), storageClassName: str('') }) })), updateStrategy: map('', { type: en('', ['RollingUpdate', 'OnDelete']) }) }) },
  DaemonSet: { spec: workloadSpec({ updateStrategy: map('', { type: en('', ['RollingUpdate', 'OnDelete']) }) }) },
  Job: { spec: map('Job spec.', { template, backoffLimit: int(''), completions: int(''), parallelism: int(''), ttlSecondsAfterFinished: int(''), activeDeadlineSeconds: int('') }) },
  CronJob: { spec: map('CronJob spec.', { schedule: str('Cron expression.', { examples: ['0 2 * * *', '*/5 * * * *'] }), concurrencyPolicy: en('', ['Allow', 'Forbid', 'Replace']), suspend: bool(''), successfulJobsHistoryLimit: int(''), failedJobsHistoryLimit: int(''), jobTemplate: map('', { spec: map('', { template, backoffLimit: int('') }) }) }) },
  Pod: { spec: podSpec },
  Service: { spec: map('Service spec.', { type: en('Exposure type.', ['ClusterIP', 'NodePort', 'LoadBalancer', 'ExternalName']), selector: free('Pods to route to.'), ports: list('', port), clusterIP: str(''), sessionAffinity: en('', ['None', 'ClientIP']), externalName: str('') }) },
  Ingress: { spec: map('Ingress spec.', { ingressClassName: str('', { examples: ['nginx', 'traefik'] }), tls: list('', map('', { hosts: strs(''), secretName: str('', { dyn: 'k8s:Secret' }) })), rules: list('', map('', { host: str(''), http: map('', { paths: list('', map('', { path: str(''), pathType: en('', ['Prefix', 'Exact', 'ImplementationSpecific']), backend: ingressBackend })) }) })), defaultBackend: ingressBackend }) },
  ConfigMap: { data: free('Configuration key/values.'), binaryData: free(''), immutable: bool('') },
  Secret: { type: en('', ['Opaque', 'kubernetes.io/tls', 'kubernetes.io/dockerconfigjson', 'kubernetes.io/basic-auth', 'kubernetes.io/ssh-auth']), stringData: free('Plain values (do not commit!).'), data: free('Base64 values (do not commit!).') },
  PersistentVolumeClaim: { spec: map('PVC spec.', { accessModes: strs('', { snippet: 'accessModes:\n  - ReadWriteOnce' }), resources: map('', { requests: map('', { storage: str('', { examples: ['1Gi', '10Gi'] }) }) }), storageClassName: str(''), volumeMode: en('', ['Filesystem', 'Block']), volumeName: str('') }) },
  HorizontalPodAutoscaler: { spec: map('HPA spec.', { scaleTargetRef: map('', { apiVersion: str('', { examples: ['apps/v1'] }), kind: en('', ['Deployment', 'StatefulSet']), name: str('', { dyn: 'k8s:Workload' }) }), minReplicas: int(''), maxReplicas: int(''), metrics: list('', map('', { type: en('', ['Resource', 'Pods', 'Object', 'External']), resource: map('', { name: en('', ['cpu', 'memory']), target: map('', { type: en('', ['Utilization', 'AverageValue']), averageUtilization: int('') }) }) })), behavior: free('') }) },
  NetworkPolicy: { spec: map('NetworkPolicy spec.', { podSelector: selector, policyTypes: strs('', { snippet: 'policyTypes:\n  - Ingress\n  - Egress' }), ingress: list('', map('', { from: list('', map('', { podSelector: selector, namespaceSelector: selector, ipBlock: map('', { cidr: str('') }) })), ports: list('', map('', { port: int(''), protocol: en('', ['TCP', 'UDP']) })) })), egress: list('', map('', { to: list('', map('', { podSelector: selector, namespaceSelector: selector, ipBlock: map('', { cidr: str('') }) })), ports: list('', map('', { port: int(''), protocol: en('', ['TCP', 'UDP']) })) })) }) },
  ServiceAccount: { automountServiceAccountToken: bool(''), imagePullSecrets: list('', map('', { name: str('') })) },
  Role: { rules: list('', map('', { apiGroups: strs(''), resources: strs(''), verbs: strs('', { examples: ['get', 'list', 'watch'] }), resourceNames: strs('') })) },
  ClusterRole: { rules: list('', map('', { apiGroups: strs(''), resources: strs(''), verbs: strs(''), resourceNames: strs('') })) },
  RoleBinding: { subjects: list('', map('', { kind: en('', ['ServiceAccount', 'User', 'Group']), name: str(''), namespace: str('') })), roleRef: map('', { apiGroup: str('', { examples: ['rbac.authorization.k8s.io'] }), kind: en('', ['Role', 'ClusterRole']), name: str('') }) },
  ClusterRoleBinding: { subjects: list('', map('', { kind: en('', ['ServiceAccount', 'User', 'Group']), name: str(''), namespace: str('') })), roleRef: map('', { apiGroup: str(''), kind: en('', ['ClusterRole']), name: str('') }) },
  Namespace: {},
};

export const K8S_KINDS = Object.keys(bySchema);

const API_VERSIONS: Record<string, string> = {
  Deployment: 'apps/v1', StatefulSet: 'apps/v1', DaemonSet: 'apps/v1', Job: 'batch/v1', CronJob: 'batch/v1', Pod: 'v1', Service: 'v1', Ingress: 'networking.k8s.io/v1', ConfigMap: 'v1', Secret: 'v1', PersistentVolumeClaim: 'v1', HorizontalPodAutoscaler: 'autoscaling/v2', NetworkPolicy: 'networking.k8s.io/v1', ServiceAccount: 'v1', Role: 'rbac.authorization.k8s.io/v1', ClusterRole: 'rbac.authorization.k8s.io/v1', RoleBinding: 'rbac.authorization.k8s.io/v1', ClusterRoleBinding: 'rbac.authorization.k8s.io/v1', Namespace: 'v1',
};

export function k8sSchema(kind: string | undefined): SNode {
  const extra = kind ? bySchema[kind] ?? {} : {};
  return map('Kubernetes object', {
    apiVersion: en('API group/version.', [...new Set(Object.values(API_VERSIONS))]),
    kind: en('Object kind.', K8S_KINDS),
    metadata,
    ...extra,
    ...(kind ? {} : { spec: free('Object specification.'), data: free('') }),
  });
}
export function k8sApiVersion(kind: string): string | undefined {
  return API_VERSIONS[kind];
}

const dep = (name: string, port: number) => `apiVersion: apps/v1
kind: Deployment
metadata:
  name: \${1:${name}}
  labels:
    app.kubernetes.io/name: \${1:${name}}
spec:
  replicas: 2
  selector:
    matchLabels:
      app.kubernetes.io/name: \${1:${name}}
  template:
    metadata:
      labels:
        app.kubernetes.io/name: \${1:${name}}
    spec:
      securityContext:
        runAsNonRoot: true
        seccompProfile:
          type: RuntimeDefault
      containers:
        - name: \${1:${name}}
          image: \${2:ghcr.io/acme/${name}:1.0.0}
          ports:
            - containerPort: \${3:${port}}
          resources:
            requests: { cpu: 100m, memory: 128Mi }
            limits: { memory: 256Mi }
          securityContext:
            allowPrivilegeEscalation: false
            readOnlyRootFilesystem: true
            capabilities: { drop: [ALL] }
          readinessProbe:
            httpGet: { path: /healthz, port: \${3:${port}} }
          livenessProbe:
            httpGet: { path: /healthz, port: \${3:${port}} }
            initialDelaySeconds: 10`;

export const K8S_ROOT_SNIPPETS: { label: string; body: string; doc: string }[] = [
  { label: 'Deployment (hardened)', body: dep('app', 8080), doc: 'Deployment with probes, limits and a restricted security context' },
  { label: 'Service (ClusterIP)', body: 'apiVersion: v1\nkind: Service\nmetadata:\n  name: ${1:app}\nspec:\n  selector:\n    app.kubernetes.io/name: ${1:app}\n  ports:\n    - port: 80\n      targetPort: ${2:8080}', doc: 'ClusterIP service' },
  { label: 'Ingress (TLS)', body: 'apiVersion: networking.k8s.io/v1\nkind: Ingress\nmetadata:\n  name: ${1:app}\n  annotations:\n    cert-manager.io/cluster-issuer: letsencrypt\nspec:\n  ingressClassName: nginx\n  tls:\n    - hosts: [${2:app.example.com}]\n      secretName: ${1:app}-tls\n  rules:\n    - host: ${2:app.example.com}\n      http:\n        paths:\n          - path: /\n            pathType: Prefix\n            backend:\n              service:\n                name: ${1:app}\n                port:\n                  number: 80', doc: 'Ingress with TLS via cert-manager' },
  { label: 'NetworkPolicy (default deny)', body: 'apiVersion: networking.k8s.io/v1\nkind: NetworkPolicy\nmetadata:\n  name: default-deny\nspec:\n  podSelector: {}\n  policyTypes:\n    - Ingress\n    - Egress', doc: 'Deny all traffic in a namespace' },
  { label: 'HorizontalPodAutoscaler', body: 'apiVersion: autoscaling/v2\nkind: HorizontalPodAutoscaler\nmetadata:\n  name: ${1:app}\nspec:\n  scaleTargetRef:\n    apiVersion: apps/v1\n    kind: Deployment\n    name: ${1:app}\n  minReplicas: 2\n  maxReplicas: 10\n  metrics:\n    - type: Resource\n      resource:\n        name: cpu\n        target:\n          type: Utilization\n          averageUtilization: 70', doc: 'CPU-based autoscaling' },
  { label: 'ConfigMap', body: 'apiVersion: v1\nkind: ConfigMap\nmetadata:\n  name: ${1:app}-config\ndata:\n  ${2:LOG_LEVEL}: ${3:info}', doc: 'ConfigMap' },
  { label: 'CronJob', body: 'apiVersion: batch/v1\nkind: CronJob\nmetadata:\n  name: ${1:job}\nspec:\n  schedule: "${2:0 2 * * *}"\n  concurrencyPolicy: Forbid\n  jobTemplate:\n    spec:\n      backoffLimit: 2\n      template:\n        spec:\n          restartPolicy: OnFailure\n          containers:\n            - name: ${1:job}\n              image: ${3:busybox:1.36}\n              command: ["sh", "-c", "echo hello"]', doc: 'Scheduled job' },
  { label: 'PersistentVolumeClaim', body: 'apiVersion: v1\nkind: PersistentVolumeClaim\nmetadata:\n  name: ${1:data}\nspec:\n  accessModes:\n    - ReadWriteOnce\n  resources:\n    requests:\n      storage: ${2:10Gi}', doc: 'Storage claim' },
];
