import { Handle, Position } from '@xyflow/react';
import type { NodeProps } from '@xyflow/react';
import type { Glance } from '../core/conventions';
import type { GraphNode } from '../core/types';
import { Icon } from './icons';

export interface InfraNodeData extends Record<string, unknown> {
  node: GraphNode;
  status: 'added' | 'changed' | 'removed' | 'same';
  issues: { error: number; warning: number; info: number };
  flash: number;
  dir: 'LR' | 'TB';
  glance: Glance | null;
}

function hue(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360;
  return h;
}

export function InfraNode({ data, selected }: NodeProps) {
  const d = data as InfraNodeData;
  const { node, status, issues, glance } = d;
  const entries = Object.entries(node.meta).filter(([k]) => k !== 'replicas').slice(0, 3);
  const worst = issues.error ? 'error' : issues.warning ? 'warning' : '';
  const plates = glance && glance.replicas > 1 ? Math.min(3, glance.replicas) : 0;
  return (
    <div
      className={`inode cat-${node.category} st-${status} ${worst ? 'has-' + worst : ''} ${selected ? 'sel' : ''} ${d.flash ? 'flash' : ''} ${plates ? 'plates-' + plates : ''}`}
      key={d.flash}
      style={node.group ? ({ ['--grp' as string]: `hsl(${hue(node.group)} 70% 62%)` } as React.CSSProperties) : undefined}
    >
      <Handle type="target" position={d.dir === 'LR' ? Position.Left : Position.Top} />
      <div className="inode-head">
        <span className="inode-kind" title={node.kind}><Icon name={node.category} size={13} />{node.kind}</span>
        {status !== 'same' && <span className={`pill pill-${status}`}>{status === 'added' ? 'new' : status === 'changed' ? 'edited' : 'removed'}</span>}
        {glance && glance.replicas > 0 && <span className="pill pill-replicas" title={`${glance.replicas} replicas`}>×{glance.replicas}</span>}
        {glance && <span className={`pill ${glance.gap ? 'pill-warning' : 'pill-added'}`} title={glance.gap ? `Missing ${glance.gap}` : 'Conventions met'}>{glance.score}/5</span>}
        {(issues.error > 0 || issues.warning > 0) && (
          <span className={`pill pill-${worst}`} title={`${issues.error} error(s), ${issues.warning} warning(s)`}>
            {issues.error || issues.warning}
          </span>
        )}
      </div>
      <div className="inode-label" title={node.label}>{node.label}</div>
      {glance?.dns && <div className="inode-dns">{glance.dns}</div>}
      {glance?.gap && <div className="inode-gap">Missing {glance.gap}</div>}
      {entries.map(([k, v]) => (
        <div className="inode-meta" key={k} title={`${k}: ${v}`}>
          <span>{k}</span>
          <b>{v}</b>
        </div>
      ))}
      {selected && glance && (
        <ul className="inode-checks">
          {glance.checks.map((c) => <li key={c.id} className={c.ok ? 'ok' : 'gap'}>{c.ok ? '✓' : '!'} {c.name}</li>)}
        </ul>
      )}
      <Handle type="source" position={d.dir === 'LR' ? Position.Right : Position.Bottom} />
    </div>
  );
}
