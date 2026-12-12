import { Handle, Position } from '@xyflow/react';
import type { NodeProps } from '@xyflow/react';
import type { GraphNode } from '../core/types';
import { Icon } from './icons';

export interface InfraNodeData extends Record<string, unknown> {
  node: GraphNode;
  status: 'added' | 'changed' | 'removed' | 'same';
  issues: { error: number; warning: number; info: number };
  flash: number;
  dir: 'LR' | 'TB';
}

function hue(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360;
  return h;
}

export function InfraNode({ data, selected }: NodeProps) {
  const d = data as InfraNodeData;
  const { node, status, issues } = d;
  const entries = Object.entries(node.meta).slice(0, 3);
  const worst = issues.error ? 'error' : issues.warning ? 'warning' : '';
  return (
    <div
      className={`inode cat-${node.category} st-${status} ${worst ? 'has-' + worst : ''} ${selected ? 'sel' : ''} ${d.flash ? 'flash' : ''}`}
      key={d.flash}
      style={node.group ? ({ ['--grp' as string]: `hsl(${hue(node.group)} 70% 62%)` } as React.CSSProperties) : undefined}
    >
      <Handle type="target" position={d.dir === 'LR' ? Position.Left : Position.Top} />
      <div className="inode-head">
        <span className="inode-kind" title={node.kind}><Icon name={node.category} size={13} />{node.kind}</span>
        {status !== 'same' && <span className={`pill pill-${status}`}>{status === 'added' ? 'new' : status === 'changed' ? 'edited' : 'removed'}</span>}
        {node.meta.replicas && <span className="pill pill-replicas" title={`${node.meta.replicas} replicas`}>×{node.meta.replicas}</span>}
        {(issues.error > 0 || issues.warning > 0) && (
          <span className={`pill pill-${worst}`} title={`${issues.error} error(s), ${issues.warning} warning(s)`}>
            {issues.error || issues.warning}
          </span>
        )}
      </div>
      <div className="inode-label" title={node.label}>{node.label}</div>
      {entries.map(([k, v]) => (
        <div className="inode-meta" key={k} title={`${k}: ${v}`}>
          <span>{k}</span>
          <b>{v}</b>
        </div>
      ))}
      <Handle type="source" position={d.dir === 'LR' ? Position.Right : Position.Bottom} />
    </div>
  );
}
