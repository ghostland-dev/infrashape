import type { SNode } from '../types';
import { en, free, list, map, str, strs } from '../dsl';

export const chartSchema: SNode = map('Chart.yaml', {
  apiVersion: en('Chart API version (v2 for Helm 3).', ['v2']),
  name: str('Chart name.'),
  version: str('Chart version (SemVer).', { examples: ['0.1.0'] }),
  appVersion: str('Version of the app being deployed.'),
  description: str(''),
  type: en('', ['application', 'library']),
  kubeVersion: str('Compatible Kubernetes versions.', { examples: ['>=1.27.0-0'] }),
  keywords: strs(''),
  home: str(''),
  sources: strs(''),
  maintainers: list('', map('', { name: str(''), email: str(''), url: str('') })),
  icon: str(''),
  dependencies: list('Subcharts.', map('', { name: str(''), version: str('Pin a range.'), repository: str(''), condition: str('', { examples: ['postgresql.enabled'] }), alias: str(''), tags: strs('') })),
  annotations: free(''),
});

export const valuesSnippets = [
  { label: 'values: image', body: 'image:\n  repository: ${1:ghcr.io/acme/app}\n  tag: ""\n  pullPolicy: IfNotPresent', doc: '' },
  { label: 'values: service', body: 'service:\n  type: ClusterIP\n  port: 80', doc: '' },
  { label: 'values: ingress', body: 'ingress:\n  enabled: false\n  className: nginx\n  hosts:\n    - host: ${1:app.example.com}\n      paths:\n        - path: /\n          pathType: Prefix\n  tls: []', doc: '' },
  { label: 'values: resources', body: 'resources:\n  requests:\n    cpu: 100m\n    memory: 128Mi\n  limits:\n    memory: 256Mi', doc: '' },
  { label: 'values: autoscaling', body: 'autoscaling:\n  enabled: false\n  minReplicas: 2\n  maxReplicas: 10\n  targetCPUUtilizationPercentage: 70', doc: '' },
  { label: 'values: securityContext', body: 'podSecurityContext:\n  runAsNonRoot: true\n  seccompProfile:\n    type: RuntimeDefault\nsecurityContext:\n  allowPrivilegeEscalation: false\n  readOnlyRootFilesystem: true\n  capabilities:\n    drop: [ALL]', doc: '' },
];

export const HELM_FUNCS: [string, string][] = [
  ['default', 'default "x" .Values.y'], ['quote', 'quote a value'], ['squote', ''], ['toYaml', 'render as YAML'], ['toJson', ''], ['fromYaml', ''],
  ['nindent', 'newline + indent'], ['indent', ''], ['trunc', 'trunc 63'], ['trimSuffix', ''], ['trimPrefix', ''], ['trim', ''], ['lower', ''], ['upper', ''], ['title', ''],
  ['printf', ''], ['required', 'required "msg" .Values.x'], ['tpl', 'render a string as template'], ['include', 'include "name" .'], ['lookup', 'query the cluster'],
  ['b64enc', ''], ['b64dec', ''], ['sha256sum', ''], ['replace', ''], ['contains', ''], ['hasKey', ''], ['empty', ''], ['coalesce', ''], ['ternary', 'ternary "a" "b" cond'],
  ['list', ''], ['dict', ''], ['merge', ''], ['keys', ''], ['join', ''], ['split', ''], ['semverCompare', ''], ['randAlphaNum', ''], ['uuidv4', ''], ['now', ''], ['date', ''],
];

export const HELM_BUILTINS = ['.Release.Name', '.Release.Namespace', '.Release.Service', '.Release.IsInstall', '.Release.IsUpgrade', '.Release.Revision', '.Chart.Name', '.Chart.Version', '.Chart.AppVersion', '.Values', '.Capabilities.KubeVersion', '.Capabilities.APIVersions', '.Template.Name', '.Files.Get'];

export const HELM_CONTROL = [
  { label: 'if … end', body: '{{- if ${1:.Values.enabled} }}\n$0\n{{- end }}' },
  { label: 'if … else … end', body: '{{- if ${1:.Values.enabled} }}\n$0\n{{- else }}\n\n{{- end }}' },
  { label: 'range … end', body: '{{- range ${1:.Values.items} }}\n- {{ . }}\n{{- end }}' },
  { label: 'with … end', body: '{{- with ${1:.Values.nodeSelector} }}\nnodeSelector:\n  {{- toYaml . | nindent 2 }}\n{{- end }}' },
  { label: 'define', body: '{{- define "${1:chart.name}" -}}\n$0\n{{- end -}}' },
  { label: 'include labels', body: '{{- include "${1:chart.labels}" . | nindent ${2:4} }}' },
  { label: 'toYaml values', body: '{{- toYaml ${1:.Values.resources} | nindent ${2:12} }}' },
];
