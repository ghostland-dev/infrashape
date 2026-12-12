import { file, image, slug } from './common';
import type { GenOptions, Recipe } from './common';

export const k8sRecipe: Recipe = {
  id: 'kubernetes',
  title: 'Kubernetes manifests (Kustomize)',
  group: 'Kubernetes',
  description: 'Namespace, hardened Deployment, Service, TLS Ingress, HPA, PodDisruptionBudget, default-deny NetworkPolicy and a Kustomization.',
  options: ['appName', 'namespace', 'port', 'registry', 'imageTag', 'replicas', 'ingress', 'hpa', 'domain'],
  generate(o: GenOptions) {
    const app = slug(o.appName);
    const ns = slug(o.namespace);
    const labels = `app.kubernetes.io/name: ${app}\n    app.kubernetes.io/part-of: ${app}`;
    const files = [
      file('k8s/namespace.yaml', `apiVersion: v1
kind: Namespace
metadata:
  name: ${ns}
  labels:
    pod-security.kubernetes.io/enforce: restricted
    pod-security.kubernetes.io/audit: restricted
    pod-security.kubernetes.io/warn: restricted`),
      file('k8s/serviceaccount.yaml', `apiVersion: v1
kind: ServiceAccount
metadata:
  name: ${app}
  namespace: ${ns}
automountServiceAccountToken: false`),
      file('k8s/deployment.yaml', `apiVersion: apps/v1
kind: Deployment
metadata:
  name: ${app}
  namespace: ${ns}
  labels:
    ${labels}
spec:
  replicas: ${o.replicas}
  revisionHistoryLimit: 3
  strategy:
    type: RollingUpdate
    rollingUpdate:
      maxSurge: 1
      maxUnavailable: 0
  selector:
    matchLabels:
      app.kubernetes.io/name: ${app}
  template:
    metadata:
      labels:
        ${labels}
    spec:
      serviceAccountName: ${app}
      automountServiceAccountToken: false
      terminationGracePeriodSeconds: 30
      securityContext:
        runAsNonRoot: true
        runAsUser: 10001
        runAsGroup: 10001
        fsGroup: 10001
        seccompProfile:
          type: RuntimeDefault
      topologySpreadConstraints:
        - maxSkew: 1
          topologyKey: topology.kubernetes.io/zone
          whenUnsatisfiable: ScheduleAnyway
          labelSelector:
            matchLabels:
              app.kubernetes.io/name: ${app}
      containers:
        - name: ${app}
          image: ${image(o)}:${o.imageTag}
          imagePullPolicy: IfNotPresent
          ports:
            - name: http
              containerPort: ${o.port}
          env:
            - name: PORT
              value: "${o.port}"
          resources:
            requests:
              cpu: 100m
              memory: 128Mi
            limits:
              cpu: 500m
              memory: 256Mi
          securityContext:
            allowPrivilegeEscalation: false
            readOnlyRootFilesystem: true
            runAsNonRoot: true
            capabilities:
              drop: [ALL]
          startupProbe:
            httpGet:
              path: /health
              port: http
            failureThreshold: 30
            periodSeconds: 2
          readinessProbe:
            httpGet:
              path: /health
              port: http
            periodSeconds: 10
          livenessProbe:
            httpGet:
              path: /health
              port: http
            initialDelaySeconds: 10
            periodSeconds: 20
          volumeMounts:
            - name: tmp
              mountPath: /tmp
      volumes:
        - name: tmp
          emptyDir:
            sizeLimit: 64Mi`),
      file('k8s/service.yaml', `apiVersion: v1
kind: Service
metadata:
  name: ${app}
  namespace: ${ns}
  labels:
    ${labels}
spec:
  type: ClusterIP
  selector:
    app.kubernetes.io/name: ${app}
  ports:
    - name: http
      port: 80
      targetPort: http`),
      file('k8s/pdb.yaml', `apiVersion: policy/v1
kind: PodDisruptionBudget
metadata:
  name: ${app}
  namespace: ${ns}
spec:
  minAvailable: 1
  selector:
    matchLabels:
      app.kubernetes.io/name: ${app}`),
      file('k8s/networkpolicy.yaml', `# 1) deny everything by default, 2) allow traffic from the ingress controller.
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: default-deny
  namespace: ${ns}
spec:
  podSelector: {}
  policyTypes:
    - Ingress
    - Egress
---
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: ${app}-allow
  namespace: ${ns}
spec:
  podSelector:
    matchLabels:
      app.kubernetes.io/name: ${app}
  policyTypes:
    - Ingress
    - Egress
  ingress:
    - from:
        - namespaceSelector:
            matchLabels:
              kubernetes.io/metadata.name: ingress-nginx
      ports:
        - port: ${o.port}
  egress:
    - to:
        - namespaceSelector:
            matchLabels:
              kubernetes.io/metadata.name: kube-system
      ports:
        - port: 53
          protocol: UDP
        - port: 53
          protocol: TCP`),
    ];
    const resources = ['namespace.yaml', 'serviceaccount.yaml', 'deployment.yaml', 'service.yaml', 'pdb.yaml', 'networkpolicy.yaml'];
    if (o.ingress) {
      files.push(file('k8s/ingress.yaml', `apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: ${app}
  namespace: ${ns}
  annotations:
    cert-manager.io/cluster-issuer: letsencrypt-prod
    nginx.ingress.kubernetes.io/force-ssl-redirect: "true"
spec:
  ingressClassName: nginx
  tls:
    - hosts:
        - ${o.domain}
      secretName: ${app}-tls
  rules:
    - host: ${o.domain}
      http:
        paths:
          - path: /
            pathType: Prefix
            backend:
              service:
                name: ${app}
                port:
                  number: 80`));
      resources.push('ingress.yaml');
    }
    if (o.hpa) {
      files.push(file('k8s/hpa.yaml', `apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata:
  name: ${app}
  namespace: ${ns}
spec:
  scaleTargetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: ${app}
  minReplicas: ${o.replicas}
  maxReplicas: ${o.replicas * 5}
  metrics:
    - type: Resource
      resource:
        name: cpu
        target:
          type: Utilization
          averageUtilization: 70`));
      resources.push('hpa.yaml');
    }
    files.push(file('k8s/kustomization.yaml', `apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization
namespace: ${ns}
resources:
${resources.map((r) => `  - ${r}`).join('\n')}
images:
  - name: ${image(o)}
    newTag: ${o.imageTag}`));
    return files;
  },
};
