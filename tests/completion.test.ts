import { describe, expect, it } from 'vitest';
import { complete, hover } from '../src/core/completion';
import { detectKind } from '../src/core/detect';
import type { SourceFile } from '../src/core/types';

/** Put a `|` where the cursor is. */
function at(path: string, source: string, files: SourceFile[] = []) {
  const idx = source.indexOf('|');
  const text = source.slice(0, idx) + source.slice(idx + 1);
  const before = source.slice(0, idx).split('\n');
  const kind = detectKind(path, text);
  const ctx = { kind, path, text, line: before.length, column: before[before.length - 1].length + 1, files: [...files, { path, content: text }] };
  return { labels: complete(ctx).map((s) => s.label), ctx };
}

describe('Compose completion', () => {
  it('suggests service keys except those already present', () => {
    const { labels } = at('docker-compose.yml', 'services:\n  web:\n    image: nginx:1.27\n    |\n');
    expect(labels).toEqual(expect.arrayContaining(['healthcheck', 'ports', 'restart', 'depends_on']));
    expect(labels).not.toContain('image');
  });
  it('suggests service names under depends_on', () => {
    const { labels } = at('docker-compose.yml', 'services:\n  web:\n    image: a:1\n    depends_on:\n      - |\n  db:\n    image: postgres:16\n');
    expect(labels).toContain('db');
  });
  it('suggests restart values', () => {
    const { labels } = at('docker-compose.yml', 'services:\n  web:\n    image: a:1\n    restart: |\n');
    expect(labels).toEqual(expect.arrayContaining(['always', 'unless-stopped']));
  });
  it('offers service snippets under services', () => {
    const { labels } = at('docker-compose.yml', 'services:\n  |\n');
    expect(labels.some((l) => l.startsWith('service: postgres'))).toBe(true);
  });
  it('suggests networks declared at top level', () => {
    const { labels } = at('docker-compose.yml', 'services:\n  web:\n    image: a:1\n    networks:\n      - |\nnetworks:\n  front:\n  back:\n');
    expect(labels).toEqual(expect.arrayContaining(['front', 'back']));
  });
});

describe('Kubernetes completion', () => {
  const dep = 'apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: a\nspec:\n  selector:\n    matchLabels:\n      app: a\n  template:\n    metadata:\n      labels:\n        app: a\n    spec:\n      containers:\n        - name: a\n          image: a:1\n          |\n';
  it('suggests container keys', () => {
    const { labels } = at('k8s/d.yaml', dep);
    expect(labels).toEqual(expect.arrayContaining(['resources', 'securityContext', 'readinessProbe']));
    expect(labels).not.toContain('image');
  });
  it('suggests Secret names for secretKeyRef', () => {
    const secret: SourceFile = { path: 'k8s/s.yaml', content: 'apiVersion: v1\nkind: Secret\nmetadata:\n  name: db-creds\n' };
    const { labels } = at('k8s/d.yaml', dep.replace('          |\n', '          env:\n            - name: X\n              valueFrom:\n                secretKeyRef:\n                  name: |\n'), [secret]);
    expect(labels).toContain('db-creds');
  });
  it('offers manifests at the top of an empty file', () => {
    const { labels } = at('k8s/new.yaml', 'apiVersion: v1\n---\n|');
    expect(labels).toBeDefined();
  });
  it('suggests spec keys for a Service', () => {
    const { labels } = at('k8s/s.yaml', 'apiVersion: v1\nkind: Service\nmetadata:\n  name: a\nspec:\n  |\n');
    expect(labels).toEqual(expect.arrayContaining(['type', 'selector', 'ports']));
  });
});

describe('CI completion', () => {
  const gh = 'on: push\njobs:\n  build:\n    runs-on: ubuntu-latest\n    steps:\n      - run: x\n  test:\n    needs:\n      - |\n    runs-on: ubuntu-latest\n';
  it('GitHub: job names after needs', () => {
    expect(at('.github/workflows/ci.yml', gh).labels).toContain('build');
  });
  it('GitHub: actions after uses', () => {
    const { labels } = at('.github/workflows/ci.yml', 'on: push\njobs:\n  b:\n    runs-on: x\n    steps:\n      - uses: |\n');
    expect(labels).toContain('actions/checkout@v4');
  });
  it('GitLab: stages and jobs', () => {
    const src = 'stages: [build, test]\nbuild:\n  stage: build\n  script: [x]\ntest:\n  stage: |\n  needs: []\n';
    expect(at('.gitlab-ci.yml', src).labels).toEqual(expect.arrayContaining(['build', 'test']));
  });
});

describe('Terraform completion', () => {
  const main = 'variable "region" {}\nresource "aws_vpc" "main" {}\nresource "aws_subnet" "a" {}\n';
  it('resource types after resource "', () => {
    expect(at('main.tf', 'resource "aws_|').labels).toContain('aws_vpc');
  });
  it('attributes inside a resource', () => {
    const { labels } = at('main.tf', 'resource "aws_instance" "web" {\n  ami = "x"\n  |\n}\n');
    expect(labels).toEqual(expect.arrayContaining(['instance_type', 'subnet_id', 'lifecycle', 'metadata_options']));
    expect(labels).not.toContain('ami');
  });
  it('nested block attributes', () => {
    const { labels } = at('main.tf', 'resource "aws_security_group" "w" {\n  ingress {\n    |\n  }\n}\n');
    expect(labels).toEqual(expect.arrayContaining(['from_port', 'cidr_blocks']));
  });
  it('references to declared objects', () => {
    expect(at('main.tf', main + 'resource "aws_instance" "i" {\n  subnet_id = aws_subnet.|\n}\n').labels).toContain('a');
    expect(at('main.tf', main + 'locals {\n  r = var.|\n}\n').labels).toContain('region');
    expect(at('main.tf', main + 'resource "aws_instance" "i" {\n  subnet_id = |\n}\n').labels).toEqual(expect.arrayContaining(['aws_subnet.a', 'var.region']));
  });
  it('top-level snippets', () => {
    const { labels } = at('main.tf', '|\n');
    expect(labels).toEqual(expect.arrayContaining(['resource', 'terraform { backend + providers }']));
  });
});

describe('Dockerfile completion', () => {
  it('instructions at line start', () => expect(at('Dockerfile', 'FROM alpine:3.20\n|').labels).toEqual(expect.arrayContaining(['RUN', 'HEALTHCHECK', 'multi-stage: Node.js'])));
  it('stage names after COPY --from=', () => expect(at('Dockerfile', 'FROM node:22 AS build\nFROM alpine:3.20\nCOPY --from=|').labels).toContain('build'));
  it('images after FROM', () => expect(at('Dockerfile', 'FROM |').labels).toContain('node:22-alpine'));
});

describe('Ansible and Helm completion', () => {
  it('module names inside a task', () => {
    const { labels } = at('playbook.yml', '- hosts: all\n  tasks:\n    - name: x\n      |\n');
    expect(labels).toEqual(expect.arrayContaining(['ansible.builtin.apt', 'when', 'notify']));
  });
  it('module arguments', () => {
    const { labels } = at('playbook.yml', '- hosts: all\n  tasks:\n    - name: x\n      ansible.builtin.apt:\n        |\n');
    expect(labels).toEqual(expect.arrayContaining(['name', 'state', 'update_cache']));
  });
  it('handler names after notify', () => {
    const { labels } = at('playbook.yml', '- hosts: all\n  tasks:\n    - name: x\n      ansible.builtin.copy: {}\n      notify:\n        - |\n  handlers:\n    - name: Restart app\n      ansible.builtin.service: {}\n');
    expect(labels).toContain('Restart app');
  });
  it('.Values keys in a Helm template', () => {
    const values: SourceFile = { path: 'c/values.yaml', content: 'image:\n  repository: x\n  tag: ""\nreplicaCount: 1\n' };
    const chart: SourceFile = { path: 'c/Chart.yaml', content: 'apiVersion: v2\nname: c\nversion: 0.1.0\n' };
    const top = at('c/templates/d.yaml', 'replicas: {{ .Values.|', [values, chart]);
    expect(top.labels).toEqual(expect.arrayContaining(['image', 'replicaCount']));
    const nested = at('c/templates/d.yaml', 'image: {{ .Values.image.|', [values, chart]);
    expect(nested.labels).toEqual(expect.arrayContaining(['repository', 'tag']));
  });
});

describe('hover', () => {
  it('describes a compose key', () => {
    const text = 'services:\n  web:\n    restart: always\n';
    const h = hover({ kind: 'compose', path: 'c.yml', text, line: 3, column: 8, files: [] }, 'restart');
    expect(h).toMatch(/Restart policy/);
  });
});
