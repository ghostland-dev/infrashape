import { describe, expect, it } from 'vitest';
import { addProject, addWorkspace, bucket, fromLegacy, select, writeBucket } from '../src/ui/library';
import type { SourceFile } from '../src/core/types';

const files: SourceFile[] = [{ path: 'docker-compose.yml', content: 'services: {}' }];

describe('library', () => {
  it('keeps a copy of the files in dev, stage and prod', () => {
    const lib = fromLegacy(files, 'docker-compose.yml');
    expect(lib.env).toBe('dev');
    expect(bucket(lib).files).toEqual(files);
    const prod = bucket(select(lib, { env: 'prod' }));
    expect(prod.files).toEqual(files);
    expect(prod.files).not.toBe(bucket(lib).files);
  });

  it('keeps edits in the environment where they were made', () => {
    const lib = fromLegacy(files, 'docker-compose.yml');
    const edited = writeBucket(lib, { files: [{ path: 'docker-compose.yml', content: 'dev' }], active: 'docker-compose.yml' });
    expect(bucket(select(edited, { env: 'prod' })).files[0].content).toBe('services: {}');
    expect(bucket(select(edited, { env: 'dev' })).files[0].content).toBe('dev');
  });

  it('adds a project inside the current workspace and a second workspace', () => {
    const lib = fromLegacy(files, 'docker-compose.yml');
    const withProject = addProject(lib, 'Billing');
    const ws = withProject.workspaces.find((w) => w.id === withProject.workspaceId)!;
    expect(ws.projects.map((p) => p.name)).toEqual(['Demo', 'Billing']);
    expect(bucket(withProject).files).toEqual([]);
    const withWorkspace = addWorkspace(lib, 'Labs');
    expect(withWorkspace.workspaces.map((w) => w.name)).toEqual(['Local', 'Labs']);
    expect(withWorkspace.workspaceId).not.toBe(lib.workspaceId);
  });
});
