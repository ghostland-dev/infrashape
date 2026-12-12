import { detectKind } from './detect';
import type { Diagnostic, FileKind, SourceFile } from './types';

export type StarTone = 'lit' | 'warm' | 'flare' | 'dim';

export interface StarDef {
  id: string;
  tool: string;
  lane: 'Build' | 'Ship' | 'Run' | 'Guard';
  kinds: FileKind[];
  blurb: string;
  color: string;
  x: number;
  y: number;
}

export interface StarView extends StarDef {
  files: number;
  path?: string;
  errors: number;
  warnings: number;
  lit: boolean;
  tone: StarTone;
  quest: string;
}

export interface GalaxyState {
  stars: StarView[];
  lit: number;
  total: number;
  quest: string;
}

const SECRET_RULES = new Set(['DF040', 'DF041', 'DC030', 'TF024', 'TF030', 'K8S038', 'HLM010', 'GL006', 'JK010', 'SQL010', 'GH009']);

const CATALOG: Omit<StarDef, 'x' | 'y'>[] = [
  { id: 'docker', tool: 'Docker', lane: 'Build', kinds: ['dockerfile'], blurb: 'Image layers, a pinned base, and a user that is not root.', color: '#38bdf8' },
  { id: 'compose', tool: 'Compose', lane: 'Build', kinds: ['compose'], blurb: 'Services, networks, and healthchecks on one machine.', color: '#22d3ee' },
  { id: 'terraform', tool: 'Terraform', lane: 'Ship', kinds: ['terraform'], blurb: 'Cloud resources with names, limits, and no plaintext secrets.', color: '#c084fc' },
  { id: 'ansible', tool: 'Ansible', lane: 'Ship', kinds: ['ansible-playbook', 'ansible-inventory'], blurb: 'Playbooks and inventories that stay reviewable.', color: '#f87171' },
  { id: 'actions', tool: 'GitHub Actions', lane: 'Ship', kinds: ['github-actions'], blurb: 'Workflows pinned to a commit, not a moving tag.', color: '#34d399' },
  { id: 'gitlab', tool: 'GitLab CI', lane: 'Ship', kinds: ['gitlab-ci'], blurb: 'Stages that do not echo tokens into the log.', color: '#fb923c' },
  { id: 'jenkins', tool: 'Jenkins', lane: 'Ship', kinds: ['jenkins'], blurb: 'A Jenkinsfile with an agent and no curl piped to a shell.', color: '#fbbf24' },
  { id: 'kubernetes', tool: 'Kubernetes', lane: 'Run', kinds: ['kubernetes'], blurb: 'Workloads with probes, limits, and more than one replica.', color: '#818cf8' },
  { id: 'helm', tool: 'Helm', lane: 'Run', kinds: ['helm-chart', 'helm-values', 'helm-template'], blurb: 'Charts whose values do not hide a password.', color: '#a78bfa' },
  { id: 'argocd', tool: 'Argo CD', lane: 'Run', kinds: ['argocd'], blurb: 'Applications that heal themselves and name a namespace.', color: '#2dd4bf' },
  { id: 'sql', tool: 'SQL', lane: 'Guard', kinds: ['sql'], blurb: 'Tables with keys, and no password written in the script.', color: '#f59e0b' },
  { id: 'vault', tool: 'Vault', lane: 'Guard', kinds: [], blurb: 'Secrets referenced, never written into a file.', color: '#e2e8f0' },
];

function ring(i: number, n: number): { x: number; y: number } {
  const a = -Math.PI / 2 + (i / n) * Math.PI * 2;
  return { x: 50 + Math.cos(a) * 36, y: 50 + Math.sin(a) * 34 };
}

export const STARS: StarDef[] = CATALOG.map((star, i) => ({ ...star, ...ring(i, CATALOG.length) }));

export function galaxyOf(files: SourceFile[], diagnostics: Diagnostic[]): GalaxyState {
  const secretHit = diagnostics.some((d) => SECRET_RULES.has(d.rule));
  const stars = STARS.map((star): StarView => {
    if (star.id === 'vault') {
      const lit = files.length > 0 && !secretHit;
      return {
        ...star,
        files: 0,
        errors: secretHit ? 1 : 0,
        warnings: 0,
        lit,
        tone: secretHit ? 'flare' : lit ? 'lit' : 'dim',
        quest: secretHit ? 'Move secrets out of the files' : lit ? 'The vault is quiet' : 'Open a project to light the vault',
      };
    }
    const mine = files.filter((f) => star.kinds.includes(detectKind(f.path, f.content)));
    const paths = new Set(mine.map((f) => f.path));
    const mineDiags = diagnostics.filter((d) => paths.has(d.file));
    const errors = mineDiags.filter((d) => d.severity === 'error').length;
    const warnings = mineDiags.filter((d) => d.severity === 'warning').length;
    const lit = mine.length > 0;
    const tone: StarTone = !lit ? 'dim' : errors ? 'flare' : warnings ? 'warm' : 'lit';
    const quest = !lit
      ? `Add a ${star.tool} file to light this star`
      : errors
        ? `Fix ${errors} error${errors === 1 ? '' : 's'} in ${star.tool}`
        : warnings
          ? `Clear ${warnings} warning${warnings === 1 ? '' : 's'} in ${star.tool}`
          : `${star.tool} is clear`;
    return { ...star, files: mine.length, path: mine[0]?.path, errors, warnings, lit, tone, quest };
  });
  const lit = stars.filter((s) => s.lit).length;
  const next = stars.find((s) => s.id === 'vault' && s.tone === 'flare') ?? stars.find((s) => s.tone === 'flare') ?? stars.find((s) => !s.lit);
  return { stars, lit, total: stars.length, quest: next?.quest ?? 'Every star in this environment is clear' };
}
