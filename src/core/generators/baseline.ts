import { file, slug } from './common';
import type { GenOptions, Recipe } from './common';

export const baselineRecipe: Recipe = {
  id: 'devsecops-baseline',
  title: 'DevSecOps repository baseline',
  group: 'DevSecOps',
  description: 'pre-commit hooks (gitleaks, hadolint, tflint, checkov, yamllint, ansible-lint), linter configs, SECURITY.md, .gitignore, .editorconfig and a Makefile.',
  options: ['appName'],
  generate(o: GenOptions) {
    const n = slug(o.appName);
    return [
      file('.pre-commit-config.yaml', `repos:
  - repo: https://github.com/pre-commit/pre-commit-hooks
    rev: v5.0.0
    hooks:
      - id: check-yaml
        args: [--allow-multiple-documents]
        exclude: ^charts/.*/templates/
      - id: end-of-file-fixer
      - id: trailing-whitespace
      - id: detect-private-key
      - id: check-added-large-files
  - repo: https://github.com/gitleaks/gitleaks
    rev: v8.21.2
    hooks:
      - id: gitleaks
  - repo: https://github.com/hadolint/hadolint
    rev: v2.12.0
    hooks:
      - id: hadolint-docker
  - repo: https://github.com/adrienverge/yamllint
    rev: v1.35.1
    hooks:
      - id: yamllint
        exclude: ^charts/.*/templates/
  - repo: https://github.com/antonbabenko/pre-commit-terraform
    rev: v1.96.1
    hooks:
      - id: terraform_fmt
      - id: terraform_validate
      - id: terraform_tflint
      - id: terraform_checkov
  - repo: https://github.com/ansible/ansible-lint
    rev: v24.10.0
    hooks:
      - id: ansible-lint
        files: ^ansible/
`),
      file('.gitleaks.toml', `title = "${n} gitleaks config"\n\n[extend]\nuseDefault = true\n\n[allowlist]\ndescription = "Documentation and examples"\npaths = ['''.*\\.example$''', '''docs/.*''']\n`),
      file('.yamllint.yml', `extends: default\n\nrules:\n  line-length:\n    max: 160\n    level: warning\n  document-start: disable\n  truthy:\n    allowed-values: ["true", "false", "on"]\n  comments:\n    min-spaces-from-content: 1\n`),
      file('.hadolint.yaml', `failure-threshold: warning\nignored: []\ntrustedRegistries:\n  - docker.io\n  - ghcr.io\n  - gcr.io\n  - mcr.microsoft.com\n`),
      file('.trivyignore', `# Document every accepted risk: CVE id, reason, expiry date.\n# CVE-2024-00000 exp:2026-01-01 reason: not reachable, fix upstream pending\n`),
      file('.editorconfig', `root = true\n\n[*]\ncharset = utf-8\nend_of_line = lf\nindent_style = space\nindent_size = 2\ninsert_final_newline = true\ntrim_trailing_whitespace = true\n\n[Makefile]\nindent_style = tab\n\n[*.tf]\nindent_size = 2\n`),
      file('.gitignore', `# Secrets\n.env\n.env.*\n!.env.example\nsecrets/\n*.pem\n*.key\n\n# Terraform\n.terraform/\n*.tfstate\n*.tfstate.*\n*.tfvars\n!*.tfvars.example\n\n# Ansible\n*.retry\n.vault_pass\n\n# Build\nnode_modules/\ndist/\nbuild/\ntarget/\n__pycache__/\n.venv/\ncoverage/\n.DS_Store\n`),
      file('SECURITY.md', `# Security policy\n\n## Reporting a vulnerability\n\nPlease report vulnerabilities privately through GitHub Security Advisories (or by email) instead of opening a public issue. We aim to acknowledge reports within 3 working days.\n\n## Practices\n\n- Secrets never live in Git: pre-commit and CI run gitleaks.\n- Images are built from pinned bases, run as non-root, scanned by Trivy, signed and shipped with an SBOM.\n- Infrastructure is code-reviewed, scanned (checkov/tfsec) and applied from CI only.\n- Dependencies are updated weekly by Dependabot.\n`),
      file('Makefile', `.PHONY: lint scan fmt up down

lint:
	pre-commit run --all-files

scan:
	trivy fs --scanners vuln,secret,misconfig --severity HIGH,CRITICAL .

fmt:
	terraform -chdir=terraform fmt -recursive

up:
	docker compose up --build -d

down:
	docker compose down
`),
    ];
  },
};

export const architectureRecipe: Recipe = {
  id: 'architecture-doc',
  title: 'Architecture document (Mermaid)',
  group: 'DevSecOps',
  description: 'A docs/ARCHITECTURE.md with a Mermaid diagram of the selected stack and the conventions it follows.',
  options: ['appName', 'cloud', 'db', 'cache', 'ingress', 'tfCluster', 'tfDatabase', 'domain'],
  generate(o: GenOptions) {
    const n = slug(o.appName);
    const cloudName = { aws: 'AWS', azure: 'Azure', gcp: 'Google Cloud' }[o.cloud];
    const lines: string[] = ['flowchart LR', '  user([Users]) --> edge'];
    lines.push(o.ingress ? `  edge["Ingress / Load balancer<br/>${o.domain}"] --> svc[Service ${n}]` : `  edge[Load balancer] --> svc[Service ${n}]`);
    lines.push(`  svc --> app["Deployment ${n}<br/>(${o.replicas}+ pods, non-root)"]`);
    if (o.cache) lines.push('  app --> cache[(Redis)]');
    if (o.db !== 'none' || o.tfDatabase) lines.push(`  app --> db[(${o.db === 'mysql' ? 'MySQL' : 'PostgreSQL'})]`);
    lines.push('  subgraph platform [" "]', `    ci[CI/CD pipeline] -->|scan · sign · deploy| registry[(Container registry)]`, '    registry --> app', '  end');
    return [
      file('docs/ARCHITECTURE.md', `# ${o.appName} architecture\n\nTarget platform: **${cloudName}**${o.tfCluster ? ' with a managed Kubernetes cluster' : ''}.\n\n\`\`\`mermaid\n${lines.join('\n')}\n\`\`\`\n\n## Conventions\n\n| Area | Convention |\n| --- | --- |\n| Containers | Multi-stage builds, pinned base images, non-root user, read-only root filesystem, healthchecks |\n| Kubernetes | Restricted Pod Security, resource requests/limits, probes, NetworkPolicy default-deny, PodDisruptionBudget |\n| Terraform | Pinned providers/modules, remote locked state, tags on everything, private subnets, encrypted storage |\n| Ansible | FQCN modules, idempotent tasks, vault for secrets, hardening role |\n| CI/CD | Least-privilege tokens, secret/SAST/SCA/IaC/container scans, SBOM, signed images, manual production gate |\n`),
    ];
  },
};
