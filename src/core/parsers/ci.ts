import type { Diagnostic, Graph, GraphEdge, GraphNode, SourceFile } from '../types';
import { asArray, diag, isObj, looksLikeSecretName, isPlaceholderValue, lineOfPath, mkEdge, mkNode, parseYaml, str, yamlSyntaxDiagnostics } from '../util';

const SEC_TOOLS = /(trivy|grype|snyk|semgrep|codeql|gitleaks|trufflehog|sonar|checkov|tfsec|terrascan|dependency-check|bandit|hadolint|syft|cosign|osv-scanner|kics|sast|dast|secret[_-]?detection|dependency[_-]?scanning|container[_-]?scanning|Security\/)/i;

function pipeToShell(s: string) {
  return /(curl|wget)[^|;&]*\|\s*(sudo\s+)?(ba|z)?sh\b/.test(s);
}

// ---------------------------------------------------------------------------
// GitHub Actions
// ---------------------------------------------------------------------------

function ghTriggers(on: any): string[] {
  if (typeof on === 'string') return [on];
  if (Array.isArray(on)) return on.map(str);
  if (isObj(on)) return Object.keys(on);
  return [];
}

export function lintGithub(file: SourceFile): Diagnostic[] {
  const out: Diagnostic[] = [];
  const f = file.path;
  const p = parseYaml(file.content);
  out.push(...yamlSyntaxDiagnostics(f, p));
  const y = p.docs[0];
  const d = y?.data;
  if (!isObj(d)) return out;
  const triggers = ghTriggers(d.on ?? d[true as any]);
  const jobs = isObj(d.jobs) ? d.jobs : {};
  if (!triggers.length) out.push(diag(f, 1, 'error', 'GH000', 'Workflow has no "on:" trigger.'));
  if (!Object.keys(jobs).length) out.push(diag(f, 1, 'error', 'GH000', 'Workflow has no jobs.'));
  if (!d.permissions && !Object.values(jobs).every((j: any) => j?.permissions))
    out.push(diag(f, lineOfPath(y, ['jobs']), 'warning', 'GH001', 'No "permissions:" block: the GITHUB_TOKEN may get write access by default. Declare least-privilege permissions (e.g. contents: read).'));
  if (triggers.includes('pull_request_target')) out.push(diag(f, lineOfPath(y, ['on']), 'warning', 'GH005', 'pull_request_target runs with secrets on untrusted PRs: never check out or run PR code with it.'));
  if (triggers.includes('pull_request') && !d.concurrency) out.push(diag(f, 1, 'info', 'GH008', 'Add "concurrency:" with cancel-in-progress to avoid wasted runs on PRs.'));

  for (const [id, raw] of Object.entries(jobs)) {
    const job: any = isObj(raw) ? raw : {};
    const L = (...k: (string | number)[]) => lineOfPath(y, ['jobs', id, ...k]);
    for (const n of asArray<string>(job.needs)) if (!(str(n) in jobs)) out.push(diag(f, L('needs'), 'error', 'GH003', `Job "${id}" needs unknown job "${n}".`));
    if (!job['timeout-minutes'] && !job.uses) out.push(diag(f, L(), 'info', 'GH004', `Job "${id}" has no timeout-minutes (default is 6 hours).`));
    if (job.uses) checkUses(f, str(job.uses), L('uses'), out);
    asArray<any>(job.steps).forEach((s, i) => {
      const SL = (k?: string) => L('steps', i, ...(k ? [k] : []));
      if (typeof s?.uses === 'string') {
        checkUses(f, s.uses, SL('uses'), out);
        if (/actions\/checkout/.test(s.uses) && triggers.includes('pull_request_target') && /head/.test(str(s.with?.ref)))
          out.push(diag(f, SL('with'), 'error', 'GH006', 'Checking out PR head code under pull_request_target is a classic privilege-escalation vector.'));
      }
      if (typeof s?.run === 'string') {
        if (/\$\{\{\s*github\.(event\.(issue|pull_request|comment|review|review_comment|discussion|head_commit|pages|commits)[^}]*\.(title|body|head\.ref|label|message|name|email)|head_ref)[^}]*\}\}/.test(s.run))
          out.push(diag(f, SL('run'), 'error', 'GH007', 'Untrusted GitHub context interpolated into "run": script injection. Pass it through an env variable instead.'));
        if (/echo\s+.*\$\{\{\s*secrets\./.test(s.run)) out.push(diag(f, SL('run'), 'warning', 'GH009', 'Echoing a secret can leak it in logs.'));
        if (pipeToShell(s.run)) out.push(diag(f, SL('run'), 'warning', 'GH010', 'Piping a download into a shell is unsafe: verify a checksum first.'));
      }
    });
  }
  if (!SEC_TOOLS.test(file.content)) out.push(diag(f, 1, 'info', 'DEVSEC01', 'No security scanning detected (SAST, secrets, dependencies, container/IaC). Use Generate → DevSecOps pipeline.'));
  return out;
}

function checkUses(f: string, uses: string, line: number, out: Diagnostic[]) {
  if (uses.startsWith('./') || uses.startsWith('docker://')) return;
  const [, ref] = uses.split('@');
  if (!ref) out.push(diag(f, line, 'warning', 'GH002', `"${uses}" is not pinned to a version.`));
  else if (/^(main|master|HEAD|latest)$/.test(ref)) out.push(diag(f, line, 'warning', 'GH002', `"${uses}" tracks a moving branch: pin a tag or, better, a full commit SHA.`));
  else if (!/^[0-9a-f]{40}$/.test(ref) && !/^actions\//.test(uses)) out.push(diag(f, line, 'info', 'GH002', `Pin "${uses.split('@')[0]}" to a full commit SHA (tags can be moved).`));
}

export function githubGraph(file: SourceFile): Graph {
  const p = parseYaml(file.content);
  const y = p.docs[0];
  const d = y?.data;
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  if (!isObj(d)) return { title: 'GitHub Actions', nodes, edges, notes: [] };
  const f = file.path;
  const triggers = ghTriggers(d.on ?? d[true as any]);
  nodes.push(mkNode({ id: 'trigger', label: triggers.join(' · ') || 'trigger', kind: 'trigger', category: 'external', file: f, line: lineOfPath(y, ['on']), meta: { workflow: str(d.name), permissions: isObj(d.permissions) ? Object.entries(d.permissions).map(([k, v]) => `${k}:${v}`).join(' ') : str(d.permissions) } }));
  const jobs = isObj(d.jobs) ? d.jobs : {};
  for (const [id, raw] of Object.entries(jobs)) {
    const job: any = isObj(raw) ? raw : {};
    const steps = asArray<any>(job.steps);
    const actions = steps.map((s) => s?.uses).filter((u): u is string => typeof u === 'string').map((u) => u.replace(/@.*/, ''));
    const matrix = job.strategy?.matrix;
    nodes.push(mkNode({ id: `job:${id}`, label: str(job.name) || id, kind: job.uses ? 'reusable workflow' : 'job', category: 'pipeline', file: f, line: lineOfPath(y, ['jobs', id]), meta: { runsOn: Array.isArray(job['runs-on']) ? job['runs-on'].join(',') : str(job['runs-on']), steps: String(steps.length), actions: [...new Set(actions)].join(', '), matrix: isObj(matrix) ? Object.keys(matrix).filter((k) => k !== 'include' && k !== 'exclude').join(', ') : '', environment: str(isObj(job.environment) ? job.environment.name : job.environment), if: str(job.if), uses: str(job.uses) }, extra: JSON.stringify(job) }));
    const needs = asArray<string>(job.needs).map(str);
    if (!needs.length) edges.push(mkEdge('trigger', `job:${id}`, { kind: 'flow' }));
    for (const n of needs) if (n in jobs) edges.push(mkEdge(`job:${n}`, `job:${id}`, { kind: 'flow' }));
  }
  return { title: 'GitHub Actions', nodes, edges, notes: [`${Object.keys(jobs).length} job(s)`] };
}

// ---------------------------------------------------------------------------
// GitLab CI
// ---------------------------------------------------------------------------

const GL_RESERVED = new Set(['stages', 'variables', 'include', 'default', 'workflow', 'image', 'services', 'cache', 'before_script', 'after_script', 'pages_deploy']);

function glJobs(d: any): [string, any][] {
  return Object.entries(d).filter(([k, v]) => !GL_RESERVED.has(k) && isObj(v)) as [string, any][];
}
const needName = (n: any) => (isObj(n) ? str(n.job) : str(n));

export function lintGitlab(file: SourceFile): Diagnostic[] {
  const out: Diagnostic[] = [];
  const f = file.path;
  const p = parseYaml(file.content);
  out.push(...yamlSyntaxDiagnostics(f, p));
  const y = p.docs[0];
  const d = y?.data;
  if (!isObj(d)) return out;
  const stages: string[] = asArray<string>(d.stages).map(str);
  const all = glJobs(d);
  const names = new Set(all.map(([k]) => k));
  const known = new Set([...(stages.length ? stages : ['build', 'test', 'deploy']), '.pre', '.post']);
  for (const [name, job] of all) {
    const L = (k?: string) => lineOfPath(y, k ? [name, k] : [name]);
    const hidden = name.startsWith('.');
    if (!hidden && !job.script && !job.trigger && !job.extends && !job.run) out.push(diag(f, L(), 'error', 'GL001', `Job "${name}" has no script, trigger or extends.`));
    const stage = str(job.stage) || 'test';
    if (!hidden && !known.has(stage)) out.push(diag(f, L('stage'), 'error', 'GL002', `Job "${name}" uses undeclared stage "${stage}".`));
    for (const n of asArray(job.needs)) if (!names.has(needName(n)) && !(isObj(n) && n.pipeline)) out.push(diag(f, L('needs'), 'error', 'GL003', `Job "${name}" needs unknown job "${needName(n)}".`));
    for (const e of asArray<string>(job.extends)) if (!names.has(str(e))) out.push(diag(f, L('extends'), 'error', 'GL004', `Job "${name}" extends unknown template "${e}".`));
    const img = str(isObj(job.image) ? job.image.name : job.image);
    if (img && (img.endsWith(':latest') || (!/[:@]/.test(img.split('/').pop() ?? '') && !img.includes('$')))) out.push(diag(f, L('image'), 'warning', 'GL005', `Image "${img}" is not pinned.`));
    if (job.only || job.except) out.push(diag(f, L(job.only ? 'only' : 'except'), 'info', 'GL007', '"only/except" is legacy: use "rules:".'));
    if (/deploy|release|prod/i.test(stage) && !job.environment && !hidden) out.push(diag(f, L(), 'info', 'GL008', `Deployment job "${name}" has no "environment:" (tracking, approvals, rollbacks).`));
    if (job.allow_failure === true && /sast|secret|scan|trivy|dependency|container|audit|security/i.test(name)) out.push(diag(f, L('allow_failure'), 'warning', 'GL009', `Security job "${name}" may fail silently (allow_failure: true).`));
    const scripts = [...asArray(job.before_script), ...asArray(job.script), ...asArray(job.after_script)].map(str);
    if (scripts.some(pipeToShell)) out.push(diag(f, L('script'), 'warning', 'GL010', 'Piping a download into a shell is unsafe.'));
  }
  if (isObj(d.variables))
    for (const [k, v] of Object.entries(d.variables)) {
      const val = isObj(v) ? str(v.value) : str(v);
      if (looksLikeSecretName(k) && val && !isPlaceholderValue(val)) out.push(diag(f, lineOfPath(y, ['variables', k]), 'warning', 'GL006', `Variable "${k}" looks like a secret: define it in CI/CD settings (masked + protected).`));
    }
  if (!SEC_TOOLS.test(file.content)) out.push(diag(f, 1, 'info', 'DEVSEC01', 'No security scanning detected (SAST, secrets, dependencies, container/IaC). Use Generate → DevSecOps pipeline.'));
  return out;
}

export function gitlabGraph(file: SourceFile): Graph {
  const p = parseYaml(file.content);
  const y = p.docs[0];
  const d = y?.data;
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  if (!isObj(d)) return { title: 'GitLab CI', nodes, edges, notes: [] };
  const f = file.path;
  const declared: string[] = asArray<string>(d.stages).map(str);
  const stages = declared.length ? declared : ['build', 'test', 'deploy'];
  const jobs = glJobs(d);
  const real = jobs.filter(([k]) => !k.startsWith('.'));
  const used = stages.filter((s) => real.some(([, j]) => (str(j.stage) || 'test') === s));
  for (const s of used) nodes.push(mkNode({ id: `stage:${s}`, label: s, kind: 'stage', category: 'external', file: f, line: declared.length ? lineOfPath(y, ['stages']) : 1, meta: {} }));
  const extended = new Set(real.flatMap(([, j]) => asArray<string>(j.extends).map(str)));
  for (const [name, job] of jobs) {
    const hidden = name.startsWith('.');
    if (hidden && !extended.has(name)) continue;
    nodes.push(mkNode({ id: `job:${name}`, label: name, kind: hidden ? 'template' : 'job', category: 'pipeline', file: f, line: lineOfPath(y, [name]), meta: { stage: hidden ? '' : str(job.stage) || 'test', image: str(isObj(job.image) ? job.image.name : job.image), script: String(asArray(job.script).length), environment: str(isObj(job.environment) ? job.environment.name : job.environment), when: str(job.when), allow_failure: job.allow_failure ? 'yes' : '' }, extra: JSON.stringify(job) }));
    if (hidden) continue;
    const stage = str(job.stage) || 'test';
    const si = used.indexOf(stage);
    if (si >= 0) {
      edges.push(mkEdge(`stage:${stage}`, `job:${name}`, { kind: 'flow' }));
      if (si < used.length - 1) edges.push(mkEdge(`job:${name}`, `stage:${used[si + 1]}`, { kind: 'flow' }));
    }
    for (const n of asArray(job.needs)) if (jobs.some(([k]) => k === needName(n))) edges.push(mkEdge(`job:${needName(n)}`, `job:${name}`, { kind: 'depends', label: 'needs' }));
    for (const e of asArray<string>(job.extends)) if (extended.has(str(e))) edges.push(mkEdge(`job:${str(e)}`, `job:${name}`, { kind: 'ref', dashed: true, label: 'extends' }));
  }
  const includes = asArray<any>(d.include).map((i) => (typeof i === 'string' ? i : str(i?.local ?? i?.project ?? i?.template ?? i?.remote)));
  return { title: 'GitLab CI', nodes, edges, notes: [`${real.length} job(s)`, `${used.length} stage(s)`, ...(includes.length ? [`includes: ${includes.join(', ')}`] : [])] };
}
