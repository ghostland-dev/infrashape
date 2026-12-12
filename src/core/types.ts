export type FileKind =
  | 'dockerfile'
  | 'compose'
  | 'kubernetes'
  | 'helm-chart'
  | 'helm-values'
  | 'helm-template'
  | 'terraform'
  | 'ansible-playbook'
  | 'ansible-inventory'
  | 'github-actions'
  | 'gitlab-ci'
  | 'jenkins'
  | 'argocd'
  | 'sql'
  | 'yaml'
  | 'unknown';

export type Category =
  | 'compute'
  | 'network'
  | 'storage'
  | 'security'
  | 'config'
  | 'pipeline'
  | 'external'
  | 'other';

export interface SourceFile {
  path: string;
  content: string;
}

export interface GraphNode {
  id: string;
  label: string;
  /** Technical kind, e.g. "aws_vpc", "Deployment", "job", "stage". */
  kind: string;
  category: Category;
  file?: string;
  line?: number;
  endLine?: number;
  meta: Record<string, string>;
  /** Original object, kept so the diagram can score conventions. */
  extra?: string;
  /** Hash of everything that matters for the node — used for live diff. */
  sig: string;
  group?: string;
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  label?: string;
  kind?: 'depends' | 'network' | 'data' | 'ref' | 'flow';
  dashed?: boolean;
}

export interface Graph {
  title: string;
  nodes: GraphNode[];
  edges: GraphEdge[];
  notes: string[];
}

export type Severity = 'error' | 'warning' | 'info';

export interface Diagnostic {
  file: string;
  line: number;
  endLine?: number;
  severity: Severity;
  message: string;
  rule: string;
}

export interface Analysis {
  kind: FileKind;
  graph: Graph;
  diagnostics: Diagnostic[];
}

export interface GeneratedFile {
  path: string;
  content: string;
}

export const KIND_LABEL: Record<FileKind, string> = {
  dockerfile: 'Dockerfile',
  compose: 'Docker Compose',
  kubernetes: 'Kubernetes',
  'helm-chart': 'Helm Chart',
  'helm-values': 'Helm values',
  'helm-template': 'Helm template',
  terraform: 'Terraform',
  'ansible-playbook': 'Ansible playbook',
  'ansible-inventory': 'Ansible inventory',
  'github-actions': 'GitHub Actions',
  'gitlab-ci': 'GitLab CI',
  jenkins: 'Jenkins',
  argocd: 'Argo CD',
  sql: 'SQL',
  yaml: 'YAML',
  unknown: 'Text',
};
