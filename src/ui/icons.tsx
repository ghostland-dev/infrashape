import type { ReactNode } from 'react';
import type { Category, FileKind } from '../core/types';

export type IconName =
  | Category
  | 'dockerfile'
  | 'compose'
  | 'kubernetes'
  | 'helm'
  | 'terraform'
  | 'ansible'
  | 'github'
  | 'gitlab'
  | 'yaml'
  | 'file'
  | 'folder'
  | 'folder-open'
  | 'spark'
  | 'play'
  | 'download'
  | 'sun'
  | 'moon'
  | 'arrow-right'
  | 'arrow-down'
  | 'alert'
  | 'plus'
  | 'close'
  | 'architecture'
  | 'network-view'
  | 'copy'
  | 'jenkins'
  | 'argocd'
  | 'sql';

function P({ d }: { d: string }) {
  return <path d={d} />;
}

function iconBody(name: IconName): ReactNode {
  const body: Record<IconName, ReactNode> = {
  compute: (<><rect x="4" y="4" width="16" height="16" rx="2" /><P d="M8 9h8M8 12h8M8 15h5" /></>),
  network: (<><circle cx="6" cy="12" r="2" /><circle cx="18" cy="7" r="2" /><circle cx="18" cy="17" r="2" /><P d="M8 12h8M16.2 8.4 8.5 11.2M16.2 15.6 8.5 12.8" /></>),
  storage: (<><ellipse cx="12" cy="7" rx="7" ry="3" /><P d="M5 7v10c0 1.7 3.1 3 7 3s7-1.3 7-3V7" /></>),
  security: <P d="M12 3 5 6v6c0 4 3 6.5 7 8 4-1.5 7-4 7-8V6l-7-3z" />,
  config: (<><P d="M4 8h10M18 8h2M4 16h2M10 16h10" /><circle cx="16" cy="8" r="2" /><circle cx="8" cy="16" r="2" /></>),
  pipeline: <P d="M4 12h4l3-5 4 10 3-5h2" />,
  external: (<><circle cx="12" cy="12" r="8" /><P d="M4 12h16M12 4c2.5 2.4 2.5 13.6 0 16M12 4c-2.5 2.4-2.5 13.6 0 16" /></>),
  other: <P d="M12 3 21 12 12 21 3 12z" />,
  dockerfile: <P d="M4 16h4v3H4zM9 13h4v3H9zM14 10h4v3h-4zM9 16h4v3H9zM14 13h4v3h-4z" />,
  compose: (<><rect x="3" y="8" width="7" height="7" rx="1" /><rect x="14" y="8" width="7" height="7" rx="1" /><P d="M10 11.5h4" /></>),
  kubernetes: <P d="M12 3 20 8v8l-8 5-8-5V8z" />,
  helm: (<><circle cx="12" cy="12" r="3" /><P d="M12 3v6M12 15v6M4.5 7.5 9 10.5M15 13.5l4.5 3M4.5 16.5 9 13.5M15 10.5l4.5-3" /></>),
  terraform: <P d="M5 6h6v5H5zM13 6h6v5h-6zM9 13h6v5H9z" />,
  ansible: (<><circle cx="7" cy="7" r="2" /><circle cx="7" cy="12" r="2" /><circle cx="7" cy="17" r="2" /><P d="M11 7h8M11 12h8M11 17h8" /></>),
  github: (<><rect x="4" y="4" width="16" height="16" rx="3" /><P d="M10 12.5 12.5 15 17 9" /></>),
  gitlab: <P d="M12 20 4 12l3-7 2 5h6l2-5 3 7z" />,
  yaml: (<><P d="M7 3h8l4 4v14H7z" /><P d="M15 3v4h4M9 12h6M9 16h6" /></>),
  file: (<><P d="M7 3h8l4 4v14H7z" /><P d="M15 3v4h4" /></>),
  folder: <P d="M3 7h6l2 2h10v10H3z" />,
  'folder-open': (<><P d="M3 7h6l2 2h10v3H5z" /><P d="M5 12h16l-2 7H3z" /></>),
  spark: <P d="M12 3v6M12 15v6M3 12h6M15 12h6M6 6l4 4M14 14l4 4M18 6l-4 4M10 14l-4 4" />,
  play: <P d="M8 5v14l12-7z" />,
  download: <P d="M12 4v11M7 11l5 5 5-5M5 19h14" />,
  sun: (<><circle cx="12" cy="12" r="4" /><P d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M19.1 4.9l-1.4 1.4M6.3 17.7l-1.4 1.4" /></>),
  moon: <P d="M16 3a8 8 0 1 0 5 14 7 7 0 0 1-5-14z" />,
  'arrow-right': <P d="M4 12h14M13 6l6 6-6 6" />,
  'arrow-down': <P d="M12 4v14M6 13l6 6 6-6" />,
  alert: (<><P d="M12 4 3 19h18z" /><P d="M12 9v5M12 17h.01" /></>),
  plus: <P d="M12 5v14M5 12h14" />,
  close: <P d="M6 6l12 12M18 6 6 18" />,
  architecture: (<><rect x="3" y="4" width="7" height="6" rx="1" /><rect x="14" y="4" width="7" height="6" rx="1" /><rect x="8.5" y="14" width="7" height="6" rx="1" /><P d="M6.5 10v2.5h11V10M12 12.5V14" /></>),
  'network-view': (<><circle cx="12" cy="6" r="2" /><circle cx="6" cy="17" r="2" /><circle cx="18" cy="17" r="2" /><P d="M12 8v3M10.2 12.2 7.2 15.2M13.8 12.2l3 3" /></>),
  copy: (<><rect x="8" y="8" width="11" height="11" rx="1.5" /><P d="M5 15V5h10" /></>),
  jenkins: (<><rect x="4" y="4" width="16" height="16" rx="2" /><P d="M8 12h8M8 8h3M8 16h5" /></>),
  argocd: (<><circle cx="12" cy="12" r="3" /><P d="M12 5v2M12 17v2M5 12h2M17 12h2M7 7l1.5 1.5M15.5 15.5 17 17M17 7l-1.5 1.5M8.5 15.5 7 17" /></>),
  sql: (<><ellipse cx="12" cy="7" rx="7" ry="3" /><P d="M5 7v5c0 1.7 3.1 3 7 3s7-1.3 7-3V7M5 12v5c0 1.7 3.1 3 7 3s7-1.3 7-3v-5" /></>),
  };
  return body[name];
}

const FILE_ICON: Record<FileKind, IconName> = {
  dockerfile: 'dockerfile',
  compose: 'compose',
  kubernetes: 'kubernetes',
  'helm-chart': 'helm',
  'helm-values': 'helm',
  'helm-template': 'helm',
  terraform: 'terraform',
  'ansible-playbook': 'ansible',
  'ansible-inventory': 'ansible',
  'github-actions': 'github',
  'gitlab-ci': 'gitlab',
  jenkins: 'jenkins',
  argocd: 'argocd',
  sql: 'sql',
  yaml: 'yaml',
  unknown: 'file',
};

export function iconForFile(kind: FileKind): IconName {
  return FILE_ICON[kind];
}

export function Icon({ name, size = 16 }: { name: IconName; size?: number }) {
  return (
    <svg className="ico" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      {iconBody(name)}
    </svg>
  );
}
