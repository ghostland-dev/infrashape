import { describe, expect, it } from 'vitest';
import { glanceOf } from '../src/core/conventions';
import type { Graph, GraphNode } from '../src/core/types';

function node(partial: Partial<GraphNode> & Pick<GraphNode, 'id' | 'label' | 'kind'>): GraphNode {
  return { category: 'compute', meta: {}, sig: 's', ...partial };
}

describe('glanceOf', () => {
  it('scores a deployment and names the first gap', () => {
    const deploy = node({
      id: 'd',
      label: 'shop-web',
      kind: 'Deployment',
      meta: { replicas: '3', images: 'ghcr.io/acme/shop-web:1.4.2' },
      extra: JSON.stringify({ spec: { replicas: 3, template: { spec: { containers: [{ image: 'ghcr.io/acme/shop-web:1.4.2', readinessProbe: { httpGet: { path: '/healthz' } } }] } } } }),
    });
    const ingress = node({ id: 'i', label: 'shop', kind: 'Ingress', category: 'network', meta: { hosts: 'shop.example.com' }, extra: '{"spec":{"rules":[{"host":"shop.example.com","http":{"paths":[{"backend":{"service":{"name":"shop-web"}}}]}}]}}' });
    const graph: Graph = { title: 'Kubernetes', nodes: [deploy, ingress], edges: [], notes: [] };
    const g = glanceOf(deploy, graph, 'prod');
    expect(g?.score).toBe(4);
    expect(g?.gap).toBe('resource limits');
    expect(g?.dns).toBe('shop.example.com');
  });

  it('treats one replica as healthy in dev', () => {
    const deploy = node({ id: 'd', label: 'api', kind: 'Deployment', meta: { replicas: '1' }, extra: '{}' });
    const graph: Graph = { title: 'Kubernetes', nodes: [deploy], edges: [], notes: [] };
    expect(glanceOf(deploy, graph, 'dev')?.checks.find((c) => c.id === 'ha')?.ok).toBe(true);
    expect(glanceOf(deploy, graph, 'prod')?.checks.find((c) => c.id === 'ha')?.ok).toBe(false);
  });
});
