import { describe, expect, it } from 'vitest';
import { playState } from '../src/core/play';
import type { Diagnostic, SourceFile } from '../src/core/types';

const file = (path: string, content = 'x'): SourceFile => ({ path, content });
const diag = (severity: Diagnostic['severity'], rule = 'X'): Diagnostic => ({ file: 'a', line: 1, severity, message: 'm', rule });

describe('playState', () => {
  it('starts a clean project near the top rank', () => {
    const play = playState({
      diagnostics: [],
      files: [file('Dockerfile', 'FROM alpine:3.20')],
      env: 'dev',
    });
    expect(play.health).toBe(100);
    expect(play.title).toBe('Principal');
    expect(play.badges.find((b) => b.id === 'gatekeeper')?.earned).toBe(true);
  });

  it('drops the rank when secrets and errors are present', () => {
    const play = playState({
      diagnostics: [diag('error', 'DC030'), diag('warning', 'K8S013')],
      files: [file('docker-compose.yml', 'image: postgres:16')],
      env: 'prod',
    });
    expect(play.health).toBeLessThan(100);
    expect(play.badges.find((b) => b.id === 'vault')?.earned).toBe(false);
    expect(play.badges.find((b) => b.id === 'dataplane')?.earned).toBe(true);
    expect(play.quest).toContain('error');
  });
});
