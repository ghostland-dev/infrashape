import type { SourceFile } from '../core/types';

export type EnvName = 'dev' | 'stage' | 'prod';

export interface EnvBucket {
  files: SourceFile[];
  active: string;
}

export interface Project {
  id: string;
  name: string;
  envs: Record<EnvName, EnvBucket>;
}

export interface Workspace {
  id: string;
  name: string;
  projects: Project[];
}

export interface Library {
  workspaces: Workspace[];
  workspaceId: string;
  projectId: string;
  env: EnvName;
}

const KEY = 'infrashape:library:v1';

function nid(): string {
  return crypto.randomUUID();
}

function cloneBucket(bucket: EnvBucket): EnvBucket {
  return { active: bucket.active, files: bucket.files.map((f) => ({ ...f })) };
}

function emptyBucket(): EnvBucket {
  return { files: [], active: '' };
}

export function createProject(name: string, seed?: EnvBucket): Project {
  const base = seed ? cloneBucket(seed) : emptyBucket();
  return {
    id: nid(),
    name,
    envs: { dev: cloneBucket(base), stage: cloneBucket(base), prod: cloneBucket(base) },
  };
}

export function createWorkspace(name: string, project: Project): Workspace {
  return { id: nid(), name, projects: [project] };
}

export function fromLegacy(files: SourceFile[], active: string): Library {
  const project = createProject('Demo', { files, active });
  const workspace = createWorkspace('Local', project);
  return { workspaces: [workspace], workspaceId: workspace.id, projectId: project.id, env: 'dev' };
}

export function bucket(lib: Library): EnvBucket {
  const ws = lib.workspaces.find((w) => w.id === lib.workspaceId) ?? lib.workspaces[0];
  const project = ws.projects.find((p) => p.id === lib.projectId) ?? ws.projects[0];
  return project.envs[lib.env];
}

export function writeBucket(lib: Library, next: EnvBucket): Library {
  return {
    ...lib,
    workspaces: lib.workspaces.map((w) =>
      w.id !== lib.workspaceId
        ? w
        : {
            ...w,
            projects: w.projects.map((p) => (p.id !== lib.projectId ? p : { ...p, envs: { ...p.envs, [lib.env]: { files: next.files.map((f) => ({ ...f })), active: next.active } } })),
          },
    ),
  };
}

export function select(lib: Library, next: { workspaceId?: string; projectId?: string; env?: EnvName }): Library {
  const ws = lib.workspaces.find((w) => w.id === (next.workspaceId ?? lib.workspaceId)) ?? lib.workspaces[0];
  const projectId = ws.projects.some((p) => p.id === next.projectId)
    ? next.projectId!
    : ws.projects.some((p) => p.id === lib.projectId)
      ? lib.projectId
      : ws.projects[0].id;
  return { ...lib, workspaceId: ws.id, projectId, env: next.env ?? lib.env };
}

export function addProject(lib: Library, name: string): Library {
  const project = createProject(name);
  return {
    ...lib,
    projectId: project.id,
    env: 'dev',
    workspaces: lib.workspaces.map((w) => (w.id === lib.workspaceId ? { ...w, projects: [...w.projects, project] } : w)),
  };
}

export function addWorkspace(lib: Library, name: string): Library {
  const workspace = createWorkspace(name, createProject('Demo'));
  return { ...lib, workspaces: [...lib.workspaces, workspace], workspaceId: workspace.id, projectId: workspace.projects[0].id, env: 'dev' };
}

export function loadLibrary(): Library | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const lib = JSON.parse(raw) as Library;
    return Array.isArray(lib.workspaces) && lib.workspaces.length ? lib : null;
  } catch {
    return null;
  }
}

export function saveLibrary(lib: Library) {
  try {
    localStorage.setItem(KEY, JSON.stringify(lib));
  } catch {
    /* quota exceeded: the library stays in memory */
  }
}
