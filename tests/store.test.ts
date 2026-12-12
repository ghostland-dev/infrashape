import { describe, expect, it } from 'vitest';
import { mergeDemoWorkspace } from '../src/ui/store';
import type { SourceFile } from '../src/core/types';

const examples: SourceFile[] = [
  { path: 'terraform/main.tf', content: 'bundled tf' },
  { path: 'Jenkinsfile', content: 'pipeline {}' },
  { path: 'argocd/shop.yaml', content: 'kind: Application' },
  { path: 'sql/schema.sql', content: 'create table users' },
];

describe('mergeDemoWorkspace', () => {
  it('adds bundled files missing from a saved demo and opens Jenkinsfile', () => {
    const saved = {
      files: [{ path: 'terraform/main.tf', content: 'edited tf' }],
      active: 'terraform/main.tf',
    };
    const next = mergeDemoWorkspace(saved, examples);
    expect(next.files.find((f) => f.path === 'terraform/main.tf')?.content).toBe('edited tf');
    expect(next.files.map((f) => f.path)).toEqual([
      'terraform/main.tf',
      'Jenkinsfile',
      'argocd/shop.yaml',
      'sql/schema.sql',
    ]);
    expect(next.active).toBe('Jenkinsfile');
  });

  it('leaves a workspace that is not the demo untouched', () => {
    const saved = {
      files: [{ path: 'mine/app.tf', content: 'own' }],
      active: 'mine/app.tf',
    };
    expect(mergeDemoWorkspace(saved, examples)).toEqual(saved);
  });

  it('keeps the open file when the demo already has every bundled file', () => {
    const saved = { files: examples, active: 'sql/schema.sql' };
    expect(mergeDemoWorkspace(saved, examples)).toEqual(saved);
  });
});
