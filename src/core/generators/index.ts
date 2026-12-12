import type { GeneratedFile } from '../types';
import { ansibleRecipe } from './ansible';
import { architectureRecipe, baselineRecipe } from './baseline';
import { githubRecipe, gitlabRecipe } from './cicd';
import { DEFAULT_OPTIONS } from './common';
import type { GenOptions, OptionKey, Recipe } from './common';
import { composeRecipe } from './compose';
import { dockerRecipe } from './docker';
import { helmRecipe } from './helm';
import { k8sRecipe } from './k8s';
import { terraformRecipe } from './terraform';

export { DEFAULT_OPTIONS };
export type { GenOptions, OptionKey, Recipe };

export const RECIPES: Recipe[] = [
  dockerRecipe,
  composeRecipe,
  k8sRecipe,
  helmRecipe,
  terraformRecipe,
  ansibleRecipe,
  githubRecipe,
  gitlabRecipe,
  baselineRecipe,
  architectureRecipe,
];

export const DEFAULT_SELECTION = ['dockerfile', 'compose', 'kubernetes', 'terraform', 'github-actions', 'devsecops-baseline'];

/** Generate the files of the selected recipes (later recipes win on path clashes). */
export function generate(recipeIds: string[], options: Partial<GenOptions> = {}): GeneratedFile[] {
  const o: GenOptions = { ...DEFAULT_OPTIONS, ...options };
  const out = new Map<string, GeneratedFile>();
  for (const id of recipeIds) {
    const r = RECIPES.find((x) => x.id === id);
    if (!r) continue;
    for (const f of r.generate(o)) out.set(f.path, f);
  }
  return [...out.values()].sort((a, b) => a.path.localeCompare(b.path));
}
