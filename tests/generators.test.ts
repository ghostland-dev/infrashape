import { describe, expect, it } from 'vitest';
import { parseAllDocuments } from 'yaml';
import { analyze } from '../src/core/analyze';
import { detectKind } from '../src/core/detect';
import { DEFAULT_OPTIONS, RECIPES, generate } from '../src/core/generators';
import type { GenOptions } from '../src/core/generators';
import { parseHcl } from '../src/core/hcl';
import type { SourceFile } from '../src/core/types';

const asSource = (fs: { path: string; content: string }[]): SourceFile[] => fs.map((f) => ({ path: f.path, content: f.content }));

const OPTION_SETS: Partial<GenOptions>[] = [
  {},
  { language: 'python', port: 8000, db: 'mysql', cache: false, proxy: false, cloud: 'azure', deploy: 'kubectl', sign: false },
  { language: 'go', cloud: 'gcp', ingress: false, hpa: false, db: 'none', ansibleDocker: false, ansibleHardening: false, deploy: 'none' },
  { language: 'java', tfVpc: false, tfCluster: false, tfDatabase: false, tfBucket: true, tfRegistry: false },
  { language: 'dotnet', registry: 'registry.example.com/team', tfCluster: false },
  { language: 'rust' },
  { language: 'static' },
];

describe('generators', () => {
  it('produce well-formed files for every recipe and option set', () => {
    for (const [i, opts] of OPTION_SETS.entries()) {
      const files = generate(RECIPES.map((r) => r.id), opts);
      expect(files.length).toBeGreaterThan(30);
      for (const f of files) {
        expect(f.content.endsWith('\n')).toBe(true);
        if (/\.ya?ml$/.test(f.path) && !f.path.includes('/templates/')) {
          const docs = parseAllDocuments(f.content, { merge: true });
          for (const d of Array.isArray(docs) ? docs : [docs]) expect(d.errors.map((e) => e.message), `${f.path} (set ${i})`).toEqual([]);
        }
        if (f.path.endsWith('.tf')) expect(parseHcl(f.content).errors, `${f.path} (set ${i})`).toEqual([]);
        if (f.path.endsWith('.json')) expect(() => JSON.parse(f.content)).not.toThrow();
      }
    }
  });

  it('has no leftover template placeholders', () => {
    const files = generate(RECIPES.map((r) => r.id));
    for (const f of files) {
      expect(f.content, f.path).not.toMatch(/\$\{(o|n|app)\b/);
      expect(f.content, f.path).not.toContain('undefined');
      expect(f.content, f.path).not.toContain('[object Object]');
    }
  });

  it('are clean under our own linter: no errors, no warnings', () => {
    for (const [i, opts] of OPTION_SETS.entries()) {
      const files = asSource(generate(RECIPES.map((r) => r.id), opts));
      const bad: string[] = [];
      for (const f of files) {
        const kind = detectKind(f.path, f.content);
        if (kind === 'unknown' || kind === 'yaml') continue;
        const a = analyze(files, f.path);
        for (const d of a.diagnostics) {
          if (d.file === f.path && (d.severity === 'error' || d.severity === 'warning')) bad.push(`[set ${i}] ${d.file}:${d.line} ${d.rule} ${d.message}`);
        }
      }
      expect([...new Set(bad)], 'diagnostics').toEqual([]);
    }
  });

  it('visualises: every generated project yields a non-empty graph', () => {
    const files = asSource(generate(['dockerfile', 'compose', 'kubernetes', 'helm', 'terraform', 'ansible', 'github-actions', 'gitlab-ci']));
    for (const f of files) {
      const kind = detectKind(f.path, f.content);
      if (['dockerfile', 'compose', 'terraform', 'github-actions', 'gitlab-ci', 'helm-chart'].includes(kind) || f.path === 'k8s/deployment.yaml' || f.path === 'ansible/site.yml') {
        expect(analyze(files, f.path).graph.nodes.length, f.path).toBeGreaterThan(0);
      }
    }
  });

  it('respects options', () => {
    const files = generate(['kubernetes', 'terraform'], { ingress: false, hpa: false, cloud: 'gcp' });
    const paths = files.map((f) => f.path);
    expect(paths).not.toContain('k8s/ingress.yaml');
    expect(paths).not.toContain('k8s/hpa.yaml');
    expect(files.find((f) => f.path === 'terraform/versions.tf')?.content).toContain('hashicorp/google');
    expect(DEFAULT_OPTIONS.cloud).toBe('aws');
  });
});
