import { describe, expect, it } from 'vitest';
import { analyze, diffGraphs, networkView } from '../src/core/analyze';
import { detectKind } from '../src/core/detect';
import { loadExamples } from './helpers';

const files = loadExamples();
const run = (path: string) => analyze(files, path);
const rules = (path: string) => run(path).diagnostics.filter((d) => d.file === path).map((d) => d.rule);
const hasEdge = (g: ReturnType<typeof run>['graph'], s: string, t: string) => g.edges.some((e) => e.source === s && e.target === t);

describe('detectKind', () => {
  it('recognises every example file', () => {
    const kinds = Object.fromEntries(files.map((f) => [f.path, detectKind(f.path, f.content)]));
    expect(kinds['Dockerfile']).toBe('dockerfile');
    expect(kinds['docker-compose.yml']).toBe('compose');
    expect(kinds['k8s/deployment.yaml']).toBe('kubernetes');
    expect(kinds['terraform/main.tf']).toBe('terraform');
    expect(kinds['ansible/playbook.yml']).toBe('ansible-playbook');
    expect(kinds['ansible/inventory.ini']).toBe('ansible-inventory');
    expect(kinds['helm/shop/Chart.yaml']).toBe('helm-chart');
    expect(kinds['helm/shop/values.yaml']).toBe('helm-values');
    expect(kinds['helm/shop/templates/deployment.yaml']).toBe('helm-template');
    expect(kinds['.github/workflows/ci.yml']).toBe('github-actions');
    expect(kinds['.gitlab-ci.yml']).toBe('gitlab-ci');
    expect(kinds['Jenkinsfile']).toBe('jenkins');
    expect(kinds['argocd/shop.yaml']).toBe('argocd');
    expect(kinds['sql/schema.sql']).toBe('sql');
  });
});

describe('Dockerfile', () => {
  const r = run('Dockerfile');
  it('builds the multi-stage graph', () => {
    expect(r.graph.nodes.map((n) => n.id)).toEqual(expect.arrayContaining(['img:node:22-alpine', 'stage:deps', 'stage:build', 'stage:runtime']));
    expect(hasEdge(r.graph, 'stage:deps', 'stage:build')).toBe(true);
    expect(hasEdge(r.graph, 'stage:build', 'stage:runtime')).toBe(true);
  });
  it('flags root user', () => expect(rules('Dockerfile')).toContain('DF060'));
  it('flags secrets, latest and curl|sh', () => {
    const bad = analyze([{ path: 'Dockerfile', content: 'FROM ubuntu\nENV API_TOKEN=abc\nRUN curl http://x | sh && apt-get install git\n' }], 'Dockerfile');
    const ids = bad.diagnostics.map((d) => d.rule);
    expect(ids).toEqual(expect.arrayContaining(['DF002', 'DF040', 'DF016', 'DF010', 'DF060']));
  });
});

describe('Compose', () => {
  const r = run('docker-compose.yml');
  it('extracts services, networks, volumes and published ports', () => {
    const ids = r.graph.nodes.map((n) => n.id);
    expect(ids).toEqual(expect.arrayContaining(['svc:web', 'svc:db', 'net:frontend', 'net:backend', 'vol:dbdata', 'host']));
    expect(hasEdge(r.graph, 'svc:db', 'svc:web')).toBe(true);
    expect(hasEdge(r.graph, 'net:backend', 'svc:db')).toBe(true);
    expect(hasEdge(r.graph, 'host', 'svc:proxy')).toBe(true);
  });
  it('lints secrets and exposed DB ports', () => {
    const ids = rules('docker-compose.yml');
    expect(ids).toContain('DC030');
    expect(ids).toContain('DC031');
  });
  it('network view keeps networks and attached services', () => {
    const nv = networkView(r.graph);
    expect(r.graph.title).toBe('Docker Compose');
    expect(nv.title).toBe('Docker Compose (network)');
    expect(nv.nodes.some((n) => n.id === 'vol:dbdata')).toBe(false);
    expect(nv.nodes.some((n) => n.id === 'net:backend')).toBe(true);
  });
});

describe('Kubernetes', () => {
  const r = run('k8s/deployment.yaml');
  it('links Ingress → Service → Deployment and config', () => {
    expect(hasEdge(r.graph, 'Ingress/shop/shop', 'Service/shop/shop-web')).toBe(true);
    expect(hasEdge(r.graph, 'Service/shop/shop-web', 'Deployment/shop/shop-web')).toBe(true);
    expect(hasEdge(r.graph, 'HorizontalPodAutoscaler/shop/shop-web', 'Deployment/shop/shop-web')).toBe(true);
    expect(hasEdge(r.graph, 'ConfigMap/shop/shop-config', 'Deployment/shop/shop-web')).toBe(true);
    expect(hasEdge(r.graph, 'PersistentVolumeClaim/shop/shop-uploads', 'Deployment/shop/shop-web')).toBe(true);
    expect(hasEdge(r.graph, 'NetworkPolicy/shop/shop-default-deny', 'Deployment/shop/shop-web')).toBe(true);
  });
  it('lints missing resources and security context', () => {
    const ids = rules('k8s/deployment.yaml');
    expect(ids).toEqual(expect.arrayContaining(['K8S036', 'K8S034']));
  });
});

describe('Terraform', () => {
  const r = run('terraform/main.tf');
  it('builds the dependency graph across files', () => {
    expect(hasEdge(r.graph, 'aws_vpc.main', 'aws_subnet.public')).toBe(true);
    expect(hasEdge(r.graph, 'aws_security_group.web', 'aws_instance.web')).toBe(true);
    expect(hasEdge(r.graph, 'var.vpc_cidr', 'aws_vpc.main')).toBe(true);
    expect(r.graph.nodes.find((n) => n.id === 'aws_vpc.main')?.category).toBe('network');
    expect(r.graph.nodes.find((n) => n.id === 'aws_db_instance.main')?.category).toBe('storage');
  });
  it('lints open SSH, hard-coded password and unused variables', () => {
    const ids = rules('terraform/main.tf');
    expect(ids).toEqual(expect.arrayContaining(['TF040', 'TF030', 'TF061']));
    expect(rules('terraform/variables.tf')).toContain('TF020');
  });
  it('detects undeclared references', () => {
    const bad = analyze([{ path: 'a.tf', content: 'resource "aws_instance" "x" {\n  ami = var.nope\n  subnet_id = aws_subnet.ghost.id\n}\n' }], 'a.tf');
    const ids = bad.diagnostics.map((d) => d.rule);
    expect(ids).toEqual(expect.arrayContaining(['TF010', 'TF011']));
  });
  it('reports unbalanced braces', () => {
    const bad = analyze([{ path: 'a.tf', content: 'resource "aws_vpc" "x" {\n  cidr_block = "10.0.0.0/16"\n' }], 'a.tf');
    expect(bad.diagnostics.some((d) => d.rule === 'TF001')).toBe(true);
  });
});

describe('Helm', () => {
  const r = run('helm/shop/templates/deployment.yaml');
  it('connects values to templates', () => {
    expect(hasEdge(r.graph, 'val:replicaCount', 'tpl:helm/shop/templates/deployment.yaml')).toBe(true);
    expect(hasEdge(r.graph, 'def:shop.fullname', 'tpl:helm/shop/templates/deployment.yaml')).toBe(true);
    expect(r.graph.nodes.some((n) => n.id === 'dep:postgresql')).toBe(true);
  });
  it('flags undefined values and template balance', () => {
    expect(rules('helm/shop/templates/deployment.yaml')).toContain('HLM020');
    const bad = analyze([{ path: 'c/templates/x.yaml', content: '{{ if .Values.a }}\nfoo: 1\n' }, { path: 'c/Chart.yaml', content: 'apiVersion: v2\nname: c\nversion: 0.1.0\n' }], 'c/templates/x.yaml');
    expect(bad.diagnostics.some((d) => d.rule === 'HLM031')).toBe(true);
  });
});

describe('Ansible', () => {
  it('builds play → tasks → handlers', () => {
    const r = run('ansible/playbook.yml');
    expect(r.graph.nodes.some((n) => n.kind === 'play')).toBe(true);
    expect(r.graph.edges.some((e) => e.label === 'notify')).toBe(true);
    expect(r.graph.nodes.some((n) => n.id === 'hosts:webservers')).toBe(true);
  });
  it('lints shell usage, latest and missing FQCN', () => {
    const ids = rules('ansible/playbook.yml');
    expect(ids).toEqual(expect.arrayContaining(['ANS010', 'ANS020', 'ANS002']));
  });
  it('parses an INI inventory', () => {
    const r = run('ansible/inventory.ini');
    expect(hasEdge(r.graph, 'grp:webservers', 'host:web1')).toBe(true);
    expect(hasEdge(r.graph, 'grp:production', 'grp:dbservers')).toBe(true);
  });
});

describe('CI/CD', () => {
  it('GitHub Actions graph follows needs', () => {
    const r = run('.github/workflows/ci.yml');
    expect(hasEdge(r.graph, 'job:lint', 'job:test')).toBe(true);
    expect(hasEdge(r.graph, 'trigger', 'job:lint')).toBe(true);
  });
  it('GitHub Actions lint finds moving refs and script injection', () => {
    expect(rules('.github/workflows/ci.yml')).toEqual(expect.arrayContaining(['GH002', 'GH007']));
  });
  it('GitLab graph has stages, needs and extends', () => {
    const r = run('.gitlab-ci.yml');
    expect(hasEdge(r.graph, 'stage:build', 'job:build')).toBe(true);
    expect(hasEdge(r.graph, 'job:build', 'job:trivy-scan')).toBe(true);
    expect(hasEdge(r.graph, 'job:.docker', 'job:build')).toBe(true);
  });
  it('GitLab lint flags unpinned images and ignored security failures', () => {
    expect(rules('.gitlab-ci.yml')).toEqual(expect.arrayContaining(['GL005', 'GL009', 'GL008']));
  });
});

describe('diffGraphs', () => {
  it('reports added, changed and removed nodes', () => {
    const a = analyze([{ path: 'x.tf', content: 'resource "aws_vpc" "a" {\n cidr_block = "10.0.0.0/16"\n}\nresource "aws_subnet" "s" {\n vpc_id = aws_vpc.a.id\n}\n' }], 'x.tf').graph;
    const b = analyze([{ path: 'x.tf', content: 'resource "aws_vpc" "a" {\n cidr_block = "10.1.0.0/16"\n}\nresource "aws_instance" "i" {\n subnet_id = aws_vpc.a.id\n}\n' }], 'x.tf').graph;
    const d = diffGraphs(a, b);
    expect([...d.added]).toEqual(['aws_instance.i']);
    expect([...d.changed]).toEqual(['aws_vpc.a']);
    expect(d.removed.map((n) => n.id)).toEqual(['aws_subnet.s']);
  });
});

import { toMermaid } from '../src/core/mermaid';
describe('toMermaid', () => {
  it('exports nodes and edges', () => {
    const m = toMermaid(run('docker-compose.yml').graph);
    expect(m.startsWith('flowchart LR')).toBe(true);
    expect(m).toContain('web');
    expect(m).toMatch(/n\d+ -->/);
  });
});
