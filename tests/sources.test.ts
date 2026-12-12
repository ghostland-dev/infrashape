import { describe, expect, it } from 'vitest';
import { analyze } from '../src/core/analyze';
import { loadExamples } from './helpers';

const files = loadExamples();
const run = (path: string) => analyze(files, path);
const rules = (path: string) => run(path).diagnostics.filter((d) => d.file === path).map((d) => d.rule);

describe('Jenkins', () => {
  it('chains the agent into stages and flags unsafe steps', () => {
    const g = run('Jenkinsfile').graph;
    expect(g.title).toBe('Jenkins');
    expect(g.nodes.map((n) => n.label)).toEqual(expect.arrayContaining(['any', 'Build', 'Deploy']));
    expect(g.edges.some((e) => e.source.startsWith('stage:0') && e.target.startsWith('stage:1'))).toBe(true);
    expect(rules('Jenkinsfile')).toEqual(expect.arrayContaining(['JK001', 'JK010', 'JK011', 'JK013']));
  });
});

describe('Argo CD', () => {
  it('links the repository, the project and the cluster', () => {
    const g = run('argocd/shop.yaml').graph;
    expect(g.title).toBe('Argo CD');
    expect(g.nodes.map((n) => n.label)).toEqual(expect.arrayContaining(['shop', 'http://github.com/acme/shop', 'default']));
    expect(rules('argocd/shop.yaml')).toEqual(expect.arrayContaining(['ARGO001', 'ARGO010', 'ARGO020', 'ARGO002']));
  });
});

describe('SQL', () => {
  it('draws tables, the foreign key and the view', () => {
    const g = run('sql/schema.sql').graph;
    expect(g.title).toBe('SQL');
    expect(g.nodes.map((n) => n.label)).toEqual(expect.arrayContaining(['users', 'orders', 'open_orders']));
    expect(g.edges.some((e) => e.label === 'fk')).toBe(true);
    expect(rules('sql/schema.sql')).toEqual(expect.arrayContaining(['SQL001', 'SQL010', 'SQL011', 'SQL020']));
  });
});
