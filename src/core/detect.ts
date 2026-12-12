import type { FileKind } from './types';

/** Guess what a file is from its path first, then from its content. */
export function detectKind(path: string, content: string): FileKind {
  const p = path.replace(/\\/g, '/');
  const base = (p.split('/').pop() ?? '').toLowerCase();

  if (/^(docker|container)file(\..+)?$/.test(base) || base.endsWith('.dockerfile')) return 'dockerfile';
  if (base.endsWith('.tf') || base.endsWith('.tfvars')) return 'terraform';
  if (base === 'chart.yaml') return 'helm-chart';
  if (/(^|\/)\.github\/workflows\/[^/]+\.ya?ml$/.test(p)) return 'github-actions';
  if (/\.gitlab-ci(\.[\w-]+)?\.ya?ml$/.test(base) || base === '.gitlab-ci.yml') return 'gitlab-ci';
  if (/(^|\/)(docker-)?compose([.-][\w.-]+)?\.ya?ml$/.test(p)) return 'compose';
  if (base === '_helpers.tpl' || base.endsWith('.tpl') || (/(^|\/)templates\//.test(p) && /\{\{/.test(content) && /\.(ya?ml|txt)$/.test(base))) return 'helm-template';
  if (/^values([.-].+)?\.ya?ml$/.test(base)) return 'helm-values';
  if (/(^|\/)(inventory|hosts)(\.ini|\.ya?ml)?$/.test(p) || /(^|\/)inventories?\//.test(p) || base.endsWith('.ini')) return 'ansible-inventory';
  if (base === 'jenkinsfile' || base.startsWith('jenkinsfile.') || base.endsWith('.jenkinsfile')) return 'jenkins';
  if (base.endsWith('.sql')) return 'sql';

  if (!/\.(ya?ml|json|groovy)$/.test(base) && base !== '') {
    if (/^\s*(pipeline|node)\s*\{/m.test(content) || /@Library\b/.test(content)) return 'jenkins';
    return 'unknown';
  }

  if (/argoproj\.io\//.test(content) && /^kind\s*:\s*(Application|ApplicationSet|AppProject)\s*$/m.test(content)) return 'argocd';
  if (/^apiVersion\s*:/m.test(content) && /^kind\s*:/m.test(content)) return 'kubernetes';
  if (/^\s*services\s*:/m.test(content) && /^\s+(image|build)\s*:/m.test(content)) return 'compose';
  if (/^jobs\s*:/m.test(content) && /^['"]?on['"]?\s*:/m.test(content)) return 'github-actions';
  if (/^- +(name|hosts|import_playbook|become|gather_facts|vars|roles|tasks)\s*:/m.test(content) && /\b(hosts|tasks|roles|import_playbook)\s*:/.test(content)) return 'ansible-playbook';
  if (/(^|\/)(roles\/[^/]+\/(tasks|handlers)|playbooks?|tasks|handlers)\//.test(p) && /^- /m.test(content)) return 'ansible-playbook';
  if (/^(all|[\w-]+)\s*:\s*\n\s+(hosts|children)\s*:/m.test(content)) return 'ansible-inventory';
  if (/^stages\s*:/m.test(content) || /^\s+script\s*:/m.test(content)) return 'gitlab-ci';
  if (/\.ya?ml$/.test(base)) return 'yaml';
  return 'unknown';
}

export function monacoLanguage(kind: FileKind, path: string): string {
  switch (kind) {
    case 'dockerfile':
      return 'dockerfile';
    case 'terraform':
      return 'hcl';
    case 'sql':
      return 'sql';
    case 'jenkins':
      return 'groovy';
    case 'ansible-inventory':
      return /\.ya?ml$/.test(path) ? 'yaml' : 'ini';
    case 'helm-template':
      return /\.tpl$/.test(path) ? 'plaintext' : 'yaml';
    case 'unknown':
      return /\.json$/.test(path) ? 'json' : /\.sh$/.test(path) ? 'shell' : 'plaintext';
    default:
      return 'yaml';
  }
}
