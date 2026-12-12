import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import type { SourceFile } from '../src/core/types';

export function loadExamples(): SourceFile[] {
  const root = join(__dirname, '..', 'examples');
  const out: SourceFile[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else out.push({ path: relative(root, full).replace(/\\/g, '/'), content: readFileSync(full, 'utf8') });
    }
  };
  walk(root);
  return out;
}
