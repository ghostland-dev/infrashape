import { Background, Controls, MarkerType, MiniMap, ReactFlow } from '@xyflow/react';
import type { Edge, Node } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { useMemo } from 'react';
import type { GraphDiff } from '../core/analyze';
import { glanceOf } from '../core/conventions';
import type { Graph, GraphEdge, GraphNode } from '../core/types';
import { InfraNode } from './InfraNode';
import type { InfraNodeData } from './InfraNode';
import { NODE_W, layout, nodeHeight } from './layout';

const nodeTypes = { infra: InfraNode };

const EDGE_COLOR: Record<string, string> = {
  network: '#2dd4bf',
  data: '#c084fc',
  ref: '#8b9bb4',
  depends: '#6ea8fe',
  flow: '#6ea8fe',
};

export interface DiagramProps {
  graph: Graph;
  diff: GraphDiff;
  flash: Set<string>;
  flashKey: number;
  issues: Map<string, { error: number; warning: number; info: number }>;
  selectedId?: string;
  onSelect(id?: string): void;
  dir: 'LR' | 'TB';
  env: string;
  resetKey: string;
  theme: 'dark' | 'light';
}

export function Diagram(p: DiagramProps) {
  const { graph, diff, flash, flashKey, issues, selectedId, onSelect, dir, env, resetKey, theme } = p;

  const { nodes, edges } = useMemo(() => {
    const live = new Set(graph.nodes.map((n) => n.id));
    const ghosts: GraphNode[] = diff.removed.filter((n) => !live.has(n.id));
    const all = [...graph.nodes, ...ghosts];
    const allIds = new Set(all.map((n) => n.id));
    const ghostEdges: GraphEdge[] = diff.removedEdges.filter((e) => allIds.has(e.source) && allIds.has(e.target));
    const allEdges = [...graph.edges, ...ghostEdges];
    const pos = layout(all, allEdges, dir);
    const ghostIds = new Set(ghosts.map((n) => n.id));

    const rfNodes: Node[] = all.map((n) => {
      const status: InfraNodeData['status'] = ghostIds.has(n.id) ? 'removed' : diff.added.has(n.id) ? 'added' : diff.changed.has(n.id) ? 'changed' : 'same';
      const data: InfraNodeData = { node: n, status, issues: issues.get(n.id) ?? { error: 0, warning: 0, info: 0 }, flash: flash.has(n.id) ? flashKey : 0, dir, glance: glanceOf(n, graph, env) };
      return { id: n.id, type: 'infra', position: pos.get(n.id) ?? { x: 0, y: 0 }, data, selected: n.id === selectedId, width: NODE_W, height: nodeHeight(n) };
    });
    const rfEdges: Edge[] = allEdges.map((e) => {
      const removed = ghostEdges.includes(e);
      const added = diff.addedEdges.has(e.id);
      const touching = selectedId && (e.source === selectedId || e.target === selectedId);
      const color = removed ? '#ef4444' : added ? '#22c55e' : EDGE_COLOR[e.kind ?? 'ref'];
      return {
        id: e.id,
        source: e.source,
        target: e.target,
        label: e.label,
        type: 'smoothstep',
        animated: added,
        markerEnd: { type: MarkerType.ArrowClosed, color, width: 16, height: 16 },
        style: { stroke: color, strokeWidth: touching ? 2.6 : 1.4, strokeDasharray: removed || e.dashed ? '6 4' : undefined, opacity: selectedId && !touching ? 0.35 : 1 },
        labelStyle: { fill: theme === 'dark' ? '#9fb3cc' : '#475569', fontSize: 10 },
        labelBgStyle: { fill: theme === 'dark' ? '#0e1420' : '#fbfcfe', fillOpacity: 0.9 },
      };
    });
    return { nodes: rfNodes, edges: rfEdges };
  }, [graph, diff, flash, flashKey, issues, selectedId, dir, env, theme]);

  if (!graph.nodes.length && !diff.removed.length) {
    return (
      <div className="empty-diagram">
        <h3>Nothing to draw yet</h3>
        <p>{graph.notes[0] ?? 'Open a Dockerfile, Compose, Kubernetes, Helm, Terraform, Ansible, CI, Jenkins, Argo CD or SQL file, or click Generate to create a project.'}</p>
      </div>
    );
  }

  return (
    <ReactFlow
      key={resetKey + dir}
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      onNodeClick={(_, n) => onSelect(n.id)}
      onPaneClick={() => onSelect(undefined)}
      fitView
      fitViewOptions={{ padding: 0.18, maxZoom: 1.05 }}
      minZoom={0.1}
      maxZoom={2}
      nodesConnectable={false}
      proOptions={{ hideAttribution: true }}
      colorMode={theme}
    >
      <Background gap={22} size={1} />
      <Controls showInteractive={false} />
      <MiniMap pannable zoomable nodeStrokeWidth={2} nodeColor={(n) => (n.data as InfraNodeData).status === 'added' ? '#22c55e' : (n.data as InfraNodeData).status === 'changed' ? '#f59e0b' : '#41536f'} />
    </ReactFlow>
  );
}
