import { detectKind } from './detect';
import type { Diagnostic, SourceFile } from './types';

export interface Badge {
  id: string;
  name: string;
  detail: string;
  earned: boolean;
}

export interface PlayState {
  health: number;
  level: number;
  title: string;
  xp: number;
  nextXp: number;
  badges: Badge[];
  quest: string;
}

const SECRET_RULES = new Set(['DF040', 'DF041', 'DC030', 'TF024', 'TF030', 'K8S038', 'HLM010', 'GL006', 'JK010', 'SQL010', 'GH009']);
const DB_FILE = /aws_db_instance|azurerm_(postgresql|mysql|mariadb)|google_sql_database_instance|image:\s*\S*(postgres|mysql|mariadb|mongo)/i;

function healthOf(diagnostics: Diagnostic[]): number {
  let penalty = 0;
  for (const d of diagnostics) {
    if (d.severity === 'error') penalty += 8;
    else if (d.severity === 'warning') penalty += 3;
  }
  return Math.max(0, Math.min(100, 100 - penalty));
}

function titleFor(health: number): string {
  if (health >= 95) return 'Principal';
  if (health >= 80) return 'DevSecOps';
  if (health >= 60) return 'Architect';
  if (health >= 40) return 'Builder';
  if (health >= 20) return 'Operator';
  return 'Incident';
}

export function playState(input: { diagnostics: Diagnostic[]; files: SourceFile[]; env: string }): PlayState {
  const { diagnostics, files, env } = input;
  const errors = diagnostics.filter((d) => d.severity === 'error').length;
  const warnings = diagnostics.filter((d) => d.severity === 'warning').length;
  const health = healthOf(diagnostics);
  const kinds = new Set(files.map((f) => detectKind(f.path, f.content)).filter((k) => k !== 'unknown' && k !== 'yaml'));
  const secretHit = diagnostics.some((d) => SECRET_RULES.has(d.rule));
  const hasDb = files.some((f) => DB_FILE.test(f.content));
  const xp = files.length * 25 + health * 4;
  const level = 1 + Math.floor(xp / 100);
  const badges: Badge[] = [
    { id: 'loaded', name: 'Project', detail: 'A project is open', earned: files.length > 0 },
    { id: 'polyglot', name: 'Polyglot', detail: 'Four formats in one project', earned: kinds.size >= 4 },
    { id: 'gatekeeper', name: 'Gatekeeper', detail: 'No errors in this environment', earned: errors === 0 },
    { id: 'vault', name: 'Vault', detail: 'No secret written in a file', earned: !secretHit },
    { id: 'dataplane', name: 'Data plane', detail: 'A database is in the project', earned: hasDb },
    { id: 'hardened', name: 'Hardened', detail: 'Health is 80 or higher', earned: health >= 80 },
    { id: 'production', name: 'Production', detail: 'Prod has no errors and health is at least 70', earned: env === 'prod' && errors === 0 && health >= 70 },
  ];
  const quest = errors
    ? `Fix ${errors} error${errors === 1 ? '' : 's'} to raise the rank`
    : warnings
      ? `Clear ${warnings} warning${warnings === 1 ? '' : 's'}`
      : 'This environment is ready to show';
  return { health, level, title: titleFor(health), xp, nextXp: level * 100, badges, quest };
}
