import { describe, expect, it } from 'vitest';
import { galaxyOf } from '../src/core/galaxy';
import type { Diagnostic, SourceFile } from '../src/core/types';

const file = (path: string, content: string): SourceFile => ({ path, content });
const diag = (filePath: string, rule: string): Diagnostic => ({ file: filePath, line: 1, severity: 'error', message: 'm', rule });

describe('galaxyOf', () => {
  it('lights a star for each tool present in the project', () => {
    const galaxy = galaxyOf(
      [
        file('Dockerfile', 'FROM alpine:3.20'),
        file('k8s/deployment.yaml', 'apiVersion: apps/v1\nkind: Deployment\n'),
      ],
      [],
    );
    expect(galaxy.stars.find((s) => s.id === 'docker')?.lit).toBe(true);
    expect(galaxy.stars.find((s) => s.id === 'kubernetes')?.lit).toBe(true);
    expect(galaxy.stars.find((s) => s.id === 'terraform')?.lit).toBe(false);
    expect(galaxy.stars.find((s) => s.id === 'vault')?.tone).toBe('lit');
    expect(galaxy.lit).toBe(3);
  });

  it('flares the vault when a secret is written in a file', () => {
    const galaxy = galaxyOf([file('Dockerfile', 'ENV TOKEN=secret')], [diag('Dockerfile', 'DF040')]);
    expect(galaxy.stars.find((s) => s.id === 'vault')?.tone).toBe('flare');
    expect(galaxy.stars.find((s) => s.id === 'docker')?.tone).toBe('flare');
    expect(galaxy.quest).toContain('secret');
  });
});
