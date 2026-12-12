import type { SNode } from '../types';
import { bool, en, free, int, list, map, named, str, strs } from '../dsl';

export const GH_ACTIONS: [string, string][] = [
  ['actions/checkout@v4', 'Check out the repository'],
  ['actions/setup-node@v4', 'Set up Node.js'],
  ['actions/setup-python@v5', 'Set up Python'],
  ['actions/setup-go@v5', 'Set up Go'],
  ['actions/setup-java@v4', 'Set up Java'],
  ['actions/cache@v4', 'Cache dependencies'],
  ['actions/upload-artifact@v4', 'Upload build artifacts'],
  ['actions/download-artifact@v4', 'Download artifacts'],
  ['actions/dependency-review-action@v4', 'Block vulnerable dependency changes in PRs'],
  ['docker/setup-buildx-action@v3', 'Docker Buildx'],
  ['docker/login-action@v3', 'Log in to a registry'],
  ['docker/metadata-action@v5', 'Image tags & labels'],
  ['docker/build-push-action@v6', 'Build and push an image'],
  ['aquasecurity/trivy-action@0.28.0', 'Trivy: vulnerabilities, secrets, misconfigurations'],
  ['github/codeql-action/init@v3', 'CodeQL: initialise SAST'],
  ['github/codeql-action/analyze@v3', 'CodeQL: analyse'],
  ['github/codeql-action/upload-sarif@v3', 'Upload SARIF results to code scanning'],
  ['gitleaks/gitleaks-action@v2', 'Secret scanning'],
  ['anchore/sbom-action@v0', 'Generate an SBOM'],
  ['sigstore/cosign-installer@v3', 'Install cosign (sign images)'],
  ['hashicorp/setup-terraform@v3', 'Set up Terraform'],
  ['azure/setup-helm@v4', 'Set up Helm'],
  ['azure/setup-kubectl@v4', 'Set up kubectl'],
  ['aws-actions/configure-aws-credentials@v4', 'AWS credentials (use OIDC)'],
  ['google-github-actions/auth@v2', 'Google Cloud auth (use OIDC)'],
  ['azure/login@v2', 'Azure login (use OIDC)'],
  ['softprops/action-gh-release@v2', 'Create a GitHub release'],
  ['ossf/scorecard-action@v2', 'OpenSSF Scorecard'],
];

const perm = en('Token permission.', ['read', 'write', 'none']);
const step = map('A step.', {
  name: str('Step name.'),
  id: str('Step id (for outputs).'),
  uses: str('Action to run (pin to a SHA in production).', { examples: GH_ACTIONS.map((a) => a[0]) }),
  with: free('Action inputs.'),
  run: str('Shell command(s).'),
  shell: en('', ['bash', 'sh', 'pwsh', 'python']),
  env: free('Environment variables.'),
  if: str('Condition.', { examples: ["github.ref == 'refs/heads/main'", 'success()', 'always()', "github.event_name == 'pull_request'"] }),
  'working-directory': str(''),
  'continue-on-error': bool(''),
  'timeout-minutes': int(''),
});

const onEvents = map('Events that trigger the workflow.', {
  push: map('', { branches: strs(''), 'branches-ignore': strs(''), tags: strs(''), paths: strs('') }),
  pull_request: map('', { branches: strs(''), types: strs('', { examples: ['opened', 'synchronize', 'reopened'] }), paths: strs('') }),
  pull_request_target: map('Runs with secrets: dangerous with untrusted code.', { branches: strs(''), types: strs('') }),
  workflow_dispatch: map('Manual trigger.', { inputs: free('Inputs.') }),
  workflow_call: map('Reusable workflow.', { inputs: free(''), secrets: free(''), outputs: free('') }),
  schedule: list('Cron schedule (UTC).', map('', { cron: str('', { examples: ['0 3 * * 1'] }) })),
  release: map('', { types: strs('') }),
  workflow_run: map('', { workflows: strs(''), types: strs('') }),
  issues: map('', { types: strs('') }),
});

export const ghJob: SNode = map('A job.', {
  name: str(''),
  'runs-on': str('Runner.', { examples: ['ubuntu-latest', 'ubuntu-24.04', 'macos-latest', 'windows-latest', 'self-hosted'] }),
  needs: strs('Jobs that must finish first.', { dyn: 'gh:jobs' }),
  if: str('Condition.'),
  permissions: map('Job token permissions.', { contents: perm, packages: perm, 'id-token': perm, 'pull-requests': perm, 'security-events': perm, actions: perm, checks: perm, issues: perm, deployments: perm }),
  environment: str('Deployment environment (approvals, secrets).', { examples: ['production', 'staging'] }),
  outputs: free('Outputs.'),
  env: free(''),
  'timeout-minutes': int('Always set one.'),
  strategy: map('', { matrix: free('Build matrix.'), 'fail-fast': bool(''), 'max-parallel': int('') }),
  steps: list('Steps.', step, {
    snippets: [
      { label: 'step: checkout', body: '- uses: actions/checkout@v4\n  with:\n    persist-credentials: false', doc: 'Checkout without leaving the token in .git' },
      { label: 'step: setup-node + cache', body: '- uses: actions/setup-node@v4\n  with:\n    node-version: ${1:22}\n    cache: npm', doc: '' },
      { label: 'step: Trivy filesystem scan', body: '- name: Trivy (vulnerabilities, secrets, IaC misconfig)\n  uses: aquasecurity/trivy-action@0.28.0\n  with:\n    scan-type: fs\n    scan-ref: .\n    scanners: vuln,secret,misconfig\n    severity: HIGH,CRITICAL\n    exit-code: "1"', doc: 'DevSecOps scan' },
      { label: 'step: Gitleaks', body: '- name: Secret scan\n  uses: gitleaks/gitleaks-action@v2\n  env:\n    GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}', doc: '' },
      { label: 'step: CodeQL', body: '- uses: github/codeql-action/init@v3\n  with:\n    languages: ${1:javascript-typescript}\n- uses: github/codeql-action/analyze@v3', doc: 'SAST' },
      { label: 'step: build & push image', body: '- uses: docker/setup-buildx-action@v3\n- uses: docker/login-action@v3\n  with:\n    registry: ghcr.io\n    username: ${{ github.actor }}\n    password: ${{ secrets.GITHUB_TOKEN }}\n- uses: docker/build-push-action@v6\n  with:\n    push: true\n    tags: ghcr.io/${{ github.repository }}:${{ github.sha }}\n    provenance: true\n    sbom: true', doc: '' },
    ],
  }),
  services: free('Service containers.'),
  container: map('', { image: str(''), options: str('') }),
  uses: str('Reusable workflow.'),
  with: free(''),
  secrets: free(''),
  'continue-on-error': bool(''),
  concurrency: map('', { group: str(''), 'cancel-in-progress': bool('') }),
});

export const githubSchema: SNode = map('GitHub Actions workflow', {
  name: str('Workflow name.'),
  'run-name': str(''),
  on: onEvents,
  permissions: map('Default token permissions. Start with contents: read.', { contents: perm, packages: perm, 'id-token': perm, 'pull-requests': perm, 'security-events': perm, actions: perm, checks: perm, issues: perm, deployments: perm, statuses: perm }),
  env: free('Workflow environment variables.'),
  defaults: map('', { run: map('', { shell: str(''), 'working-directory': str('') }) }),
  concurrency: map('Avoid duplicate runs.', { group: str('', { examples: ['${{ github.workflow }}-${{ github.ref }}'] }), 'cancel-in-progress': bool('') }),
  jobs: named('Jobs.', ghJob),
});

// ----------------------------- GitLab ------------------------------------

const rulesItem = map('', {
  if: str('', { examples: ['$CI_COMMIT_BRANCH == "main"', '$CI_PIPELINE_SOURCE == "merge_request_event"', '$CI_COMMIT_TAG'] }),
  when: en('', ['on_success', 'manual', 'always', 'never', 'delayed', 'on_failure']),
  changes: strs(''),
  exists: strs(''),
  allow_failure: bool(''),
  variables: free(''),
});

export const glJob: SNode = map('A job.', {
  stage: str('Stage name.', { dyn: 'gl:stages' }),
  image: str('Docker image (pin the tag).'),
  script: strs('Commands to run.'),
  before_script: strs(''),
  after_script: strs(''),
  needs: strs('Run as soon as these jobs finish (DAG).', { dyn: 'gl:jobs' }),
  dependencies: strs('Artifacts to fetch.', { dyn: 'gl:jobs' }),
  extends: strs('Inherit from templates.', { dyn: 'gl:jobs' }),
  rules: list('When to run.', rulesItem),
  only: free('Legacy: use rules.'),
  except: free('Legacy: use rules.'),
  variables: free(''),
  artifacts: map('', { paths: strs(''), expire_in: str('', { examples: ['1 week', '30 days'] }), when: en('', ['on_success', 'on_failure', 'always']), name: str(''), reports: map('', { junit: str(''), sast: str(''), dependency_scanning: str(''), container_scanning: str(''), secret_detection: str(''), coverage_report: free('') }) }),
  cache: map('', { key: str(''), paths: strs(''), policy: en('', ['pull', 'push', 'pull-push']) }),
  environment: map('', { name: str(''), url: str(''), action: en('', ['start', 'stop', 'prepare', 'verify', 'access']), on_stop: str('') }),
  when: en('', ['on_success', 'manual', 'always', 'never', 'delayed', 'on_failure']),
  allow_failure: bool(''),
  retry: int(''),
  timeout: str('', { examples: ['10 minutes', '1h'] }),
  tags: strs('Runner tags.'),
  services: strs('Service containers.'),
  interruptible: bool('Cancel when a newer pipeline starts.'),
  resource_group: str('Serialise jobs (e.g. deployments).'),
  parallel: int(''),
  trigger: map('', { project: str(''), include: str(''), strategy: str('') }),
  coverage: str(''),
});

export const gitlabSchema: SNode = {
  doc: 'GitLab CI pipeline',
  keys: {
    stages: strs('Ordered stage names.', { snippet: 'stages:\n  - build\n  - test\n  - scan\n  - deploy' }),
    variables: free('Global variables.'),
    include: list('Include other configuration.', map('', { local: str(''), project: str(''), remote: str(''), template: str('', { examples: ['Security/SAST.gitlab-ci.yml', 'Security/Secret-Detection.gitlab-ci.yml', 'Security/Dependency-Scanning.gitlab-ci.yml', 'Security/Container-Scanning.gitlab-ci.yml', 'Jobs/SAST-IaC.gitlab-ci.yml'] }), ref: str(''), file: str('') })),
    default: map('Defaults for all jobs.', { image: str(''), before_script: strs(''), tags: strs(''), interruptible: bool(''), retry: int('') }),
    workflow: map('', { rules: list('', rulesItem), name: str('') }),
    image: str('Default image.'),
    services: strs(''),
    cache: map('', { key: str(''), paths: strs('') }),
    before_script: strs(''),
    after_script: strs(''),
  },
  any: glJob,
};

export const gitlabRootSnippets = [
  { label: 'job: build image (Kaniko-less, dind)', body: '${1:build}:\n  stage: build\n  image: docker:27\n  services: [docker:27-dind]\n  script:\n    - docker build -t $CI_REGISTRY_IMAGE:$CI_COMMIT_SHA .\n    - docker push $CI_REGISTRY_IMAGE:$CI_COMMIT_SHA', doc: '' },
  { label: 'job: trivy scan', body: 'trivy-scan:\n  stage: scan\n  image:\n    name: aquasec/trivy:0.56.2\n    entrypoint: [""]\n  script:\n    - trivy image --exit-code 1 --severity HIGH,CRITICAL $CI_REGISTRY_IMAGE:$CI_COMMIT_SHA', doc: 'Container scan' },
  { label: 'include: GitLab security templates', body: 'include:\n  - template: Security/SAST.gitlab-ci.yml\n  - template: Security/Secret-Detection.gitlab-ci.yml\n  - template: Security/Dependency-Scanning.gitlab-ci.yml', doc: 'Built-in SAST, secrets, dependencies' },
];
