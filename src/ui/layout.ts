import dagre from '@dagrejs/dagre';
import type { GraphEdge, GraphNode } from '../core/types';

export const NODE_W = 214;
export function nodeHeight(n: GraphNode): number {
  const glance = n.kind === 'Deployment' || n.kind === 'StatefulSet' || n.kind === 'DaemonSet' || n.kind === 'service';
  return 58 + Math.min(3, Object.keys(n.meta).length) * 15 + (glance ? 28 : 0);
}

export function layout(nodes: GraphNode[], edges: GraphEdge[], dir: 'LR' | 'TB'): Map<string, { x: number; y: number }> {
  const g = new dagre.graphlib.Graph();
  g.setGraph({ rankdir: dir, nodesep: dir === 'LR' ? 26 : 40, ranksep: dir === 'LR' ? 90 : 70, marginx: 20, marginy: 20 });
  g.setDefaultEdgeLabel(() => ({}));
  const ids = new Set(nodes.map((n) => n.id));
  for (const n of nodes) g.setNode(n.id, { width: NODE_W, height: nodeHeight(n) });
  for (const e of edges) if (ids.has(e.source) && ids.has(e.target) && e.source !== e.target) g.setEdge(e.source, e.target);
  dagre.layout(g);
  const out = new Map<string, { x: number; y: number }>();
  for (const n of nodes) {
    const p = g.node(n.id);
    if (p) out.set(n.id, { x: p.x - NODE_W / 2, y: p.y - nodeHeight(n) / 2 });
  }
  return out;
}
