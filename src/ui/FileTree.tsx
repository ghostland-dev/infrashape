import { useMemo, useState } from 'react';
import type { FileKind, SourceFile } from '../core/types';
import { iconForFile, Icon } from './icons';
import { buildTree } from './store';
import type { TreeNode } from './store';

const TONE: Partial<Record<FileKind, string>> = {
  dockerfile: 'k-docker',
  compose: 'k-docker',
  kubernetes: 'k-k8s',
  'helm-chart': 'k-k8s',
  'helm-values': 'k-k8s',
  'helm-template': 'k-k8s',
  terraform: 'k-tf',
  'ansible-playbook': 'k-ansible',
  'ansible-inventory': 'k-ansible',
  'github-actions': 'k-ci',
  'gitlab-ci': 'k-ci',
  jenkins: 'k-ci',
  argocd: 'k-k8s',
  sql: 'k-sql',
  yaml: 'k-plain',
};

interface Props {
  files: SourceFile[];
  kinds: Map<string, FileKind>;
  active: string;
  issues: Map<string, { error: number; warning: number }>;
  onOpen(path: string): void;
  onDelete(path: string): void;
  onCreate(path: string): void;
}

export function FileTree({ files, kinds, active, issues, onOpen, onDelete, onCreate }: Props) {
  const tree = useMemo(() => buildTree(files), [files]);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');

  const toggle = (p: string) =>
    setCollapsed((s) => {
      const n = new Set(s);
      if (n.has(p)) n.delete(p);
      else n.add(p);
      return n;
    });

  const submit = () => {
    const p = name.trim().replace(/^\/+/, '');
    if (p) onCreate(p);
    setName('');
    setAdding(false);
  };

  const render = (nodes: TreeNode[], depth: number): React.ReactNode =>
    nodes.map((n) => {
      if (n.children) {
        const open = !collapsed.has(n.path);
        return (
          <div key={n.path}>
            <div className="tree-row dir" style={{ paddingLeft: 8 + depth * 12 }} onClick={() => toggle(n.path)}>
              <span className="caret">{open ? '▾' : '▸'}</span>
              <Icon name="folder" size={14} />
              <span className="tree-name">{n.name}</span>
            </div>
            {open && render(n.children, depth + 1)}
          </div>
        );
      }
      const kind = kinds.get(n.path) ?? 'unknown';
      const iss = issues.get(n.path);
      return (
        <div key={n.path} className={`tree-row file ${n.path === active ? 'active' : ''}`} style={{ paddingLeft: 8 + depth * 12 + 12 }} onClick={() => onOpen(n.path)} title={n.path}>
          <span className={`kbadge ${TONE[kind] ?? 'k-plain'}`}><Icon name={iconForFile(kind)} size={13} /></span>
          <span className="tree-name">{n.name}</span>
          {iss && (iss.error > 0 || iss.warning > 0) && <span className={`dot ${iss.error ? 'e' : 'w'}`} title={`${iss.error} error(s), ${iss.warning} warning(s)`}>{iss.error || iss.warning}</span>}
          <button
            className="tree-del"
            title="Remove from workspace"
            onClick={(e) => {
              e.stopPropagation();
              onDelete(n.path);
            }}
          >
            ×
          </button>
        </div>
      );
    });

  return (
    <aside className="sidebar">
      <div className="side-head">
        <span>Workspace</span>
        <button className="icon-btn" title="New file (use / for folders)" onClick={() => setAdding(true)}><Icon name="plus" size={15} /></button>
      </div>
      {adding && (
        <input
          className="new-file"
          autoFocus
          placeholder="path/to/file.tf"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') submit();
            if (e.key === 'Escape') setAdding(false);
          }}
          onBlur={submit}
        />
      )}
      <div className="tree">{render(tree, 0)}</div>
    </aside>
  );
}
