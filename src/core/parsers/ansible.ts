import type { Category, Diagnostic, Graph, GraphEdge, GraphNode, SourceFile } from '../types';
import { asArray, dedupeEdges, diag, isObj, isPlaceholderValue, lineOfPath, looksLikeSecretName, mkEdge, mkNode, parseYaml, str, yamlSyntaxDiagnostics } from '../util';
import type { YDoc } from '../util';

export const TASK_KEYWORDS = new Set([
  'name', 'when', 'tags', 'register', 'become', 'become_user', 'become_method', 'loop', 'loop_control', 'vars', 'notify', 'listen', 'changed_when', 'failed_when', 'ignore_errors', 'ignore_unreachable', 'no_log', 'delegate_to', 'delegate_facts', 'run_once', 'environment', 'args', 'block', 'rescue', 'always', 'until', 'retries', 'delay', 'check_mode', 'diff', 'connection', 'any_errors_fatal', 'throttle', 'timeout', 'module_defaults', 'collections', 'remote_user', 'port', 'debugger', 'async', 'poll', 'action', 'local_action', 'no_log',
]);
export const FQCN_CANDIDATES = new Set(['apt', 'yum', 'dnf', 'package', 'service', 'systemd', 'copy', 'template', 'file', 'lineinfile', 'blockinfile', 'replace', 'command', 'shell', 'raw', 'script', 'user', 'group', 'git', 'get_url', 'uri', 'debug', 'set_fact', 'include_tasks', 'import_tasks', 'include_role', 'import_role', 'include_vars', 'pip', 'unarchive', 'cron', 'stat', 'fail', 'assert', 'wait_for', 'meta', 'apt_key', 'apt_repository', 'hostname', 'reboot', 'ping', 'setup', 'find', 'fetch', 'synchronize', 'authorized_key', 'sysctl', 'mount', 'pause', 'add_host', 'group_by', 'gather_facts']);

const KIND_CATEGORY: [RegExp, Category][] = [
  [/(user|group|authorized_key|ufw|firewalld|iptables|selinux|sudoers|vault|pam|certificate|openssl)/, 'security'],
  [/(uri|get_url|wait_for|nmcli|netplan|hostname|dns|route|iptables|firewalld|ufw)/, 'network'],
  [/(apt|yum|dnf|package|pip|npm|service|systemd|docker|k8s|command|shell|raw|script|reboot|cron|git)/, 'compute'],
  [/(copy|template|file|lineinfile|blockinfile|replace|unarchive|fetch|synchronize|stat|find|set_fact|include_vars|debug)/, 'config'],
];
function moduleCategory(m: string): Category {
  const short = m.split('.').pop() ?? m;
  return KIND_CATEGORY.find(([re]) => re.test(short))?.[1] ?? 'other';
}

export interface TaskRef { module: string; task: any; path: (string | number)[]; name: string }

export function moduleOf(task: any): string | undefined {
  if (!isObj(task)) return undefined;
  if (typeof task.action === 'string') return task.action.split(/\s/)[0];
  if (isObj(task.action) && task.action.module) return str(task.action.module);
  if (typeof task.local_action === 'string') return task.local_action.split(/\s/)[0];
  return Object.keys(task).find((k) => !TASK_KEYWORDS.has(k) && !k.startsWith('with_'));
}

function flattenTasks(list: any, path: (string | number)[], out: TaskRef[] = []): TaskRef[] {
  asArray<any>(list).forEach((t, i) => {
    const p = [...path, i];
    if (!isObj(t)) return;
    if (t.block) {
      flattenTasks(t.block, [...p, 'block'], out);
      flattenTasks(t.rescue, [...p, 'rescue'], out);
      flattenTasks(t.always, [...p, 'always'], out);
      return;
    }
    const m = moduleOf(t);
    if (m) out.push({ module: m, task: t, path: p, name: str(t.name) });
  });
  return out;
}

export function isPlaybookData(data: any): boolean {
  return Array.isArray(data) && data.some((p) => isObj(p) && ('hosts' in p || 'import_playbook' in p));
}

function plays(data: any): any[] {
  if (!Array.isArray(data)) return [];
  return isPlaybookData(data) ? data.filter(isObj) : [{ __tasksFile: true, tasks: data }];
}

function cmdText(t: any, m: string): string {
  const v = t[m];
  if (typeof v === 'string') return v;
  if (isObj(v)) return str(v.cmd ?? v._raw_params ?? '');
  return '';
}

const REPLACEABLE = /^(ufw|firewall-cmd|apt-get|apt|yum|dnf|systemctl|service|useradd|usermod|groupadd|mkdir|chmod|chown|git\s+clone|curl|wget|cp|mv|rm|sed|tar|unzip|pip3?\s+install|ln)\b/;

export function lintAnsible(file: SourceFile): Diagnostic[] {
  const out: Diagnostic[] = [];
  const f = file.path;
  const p = parseYaml(file.content);
  out.push(...yamlSyntaxDiagnostics(f, p));
  const y = p.docs[0];
  const data = y?.data;
  if (!Array.isArray(data)) return out;

  const checkTasks = (list: any, base: (string | number)[], handlerNames: Set<string>) => {
    for (const t of flattenTasks(list, base)) {
      const L = (k?: string) => lineOfPath(y, k ? [...t.path, k] : t.path);
      const short = t.module.split('.').pop() ?? t.module;
      if (!t.name) out.push(diag(f, L(), 'info', 'ANS001', `Task using "${t.module}" has no name.`));
      if (!t.module.includes('.') && FQCN_CANDIDATES.has(t.module)) out.push(diag(f, L(t.module), 'info', 'ANS002', `Use the fully-qualified name ansible.builtin.${t.module}.`));
      if (short === 'command' || short === 'shell' || short === 'raw') {
        const c = cmdText(t.task, t.module).trim();
        if (REPLACEABLE.test(c)) out.push(diag(f, L(t.module), 'info', 'ANS010', `"${c.split(/\s+/).slice(0, 2).join(' ')}…" has a dedicated, idempotent module: avoid ${short}.`));
        const args = isObj(t.task[t.module]) ? t.task[t.module] : {};
        if (!t.task.changed_when && !t.task.creates && !t.task.removes && !args.creates && !args.removes && !t.task.when)
          out.push(diag(f, L(t.module), 'info', 'ANS011', `${short} always reports "changed": add changed_when / creates / removes.`));
        if (/(curl|wget)[^|;&]*\|\s*(sudo\s+)?(ba|z)?sh\b/.test(c)) out.push(diag(f, L(t.module), 'warning', 'ANS062', 'Piping a download into a shell is unsafe.'));
      }
      const args = isObj(t.task[t.module]) ? t.task[t.module] : {};
      if (args.state === 'latest') out.push(diag(f, L(t.module), 'info', 'ANS020', 'state: latest is not reproducible: pin a version or use state: present.'));
      const mode = args.mode;
      if (mode !== undefined) {
        if (typeof mode === 'number') out.push(diag(f, L(t.module), 'warning', 'ANS041', `Quote the file mode ("${String(mode).padStart(4, '0')}") to avoid octal ambiguity.`));
        else if (/^0?777$/.test(str(mode))) out.push(diag(f, L(t.module), 'warning', 'ANS040', 'Mode 0777 is world-writable.'));
      }
      if (args.validate_certs === false || /^(no|false)$/i.test(str(args.validate_certs))) out.push(diag(f, L(t.module), 'warning', 'ANS061', 'validate_certs is disabled.'));
      if (t.task.ignore_errors === true) out.push(diag(f, L('ignore_errors'), 'info', 'ANS050', 'ignore_errors hides failures: prefer failed_when.'));
      if (typeof t.task.when === 'string' && /\{\{.*\}\}/.test(t.task.when)) out.push(diag(f, L('when'), 'info', 'ANS071', '"when" is already a Jinja expression: drop the {{ }}.'));
      for (const [k, v] of Object.entries({ ...args, ...(isObj(t.task.vars) ? t.task.vars : {}) }))
        if (looksLikeSecretName(k) && typeof v === 'string' && v && !isPlaceholderValue(v) && !v.startsWith('$ANSIBLE_VAULT') && !/^\{\{/.test(v) && !/(_file|_path|_name|_length)$/.test(k))
          out.push(diag(f, L(), 'warning', 'ANS030', `Plain-text "${k}": encrypt it with ansible-vault.`));
      for (const n of asArray<string>(t.task.notify)) if (!handlerNames.has(str(n))) out.push(diag(f, L('notify'), 'warning', 'ANS063', `notify "${n}" has no matching handler in this play.`));
    }
  };

  data.forEach((pl, i) => {
    if (!isObj(pl)) return;
    if ('hosts' in pl || 'import_playbook' in pl) {
      if (!('hosts' in pl) && !('import_playbook' in pl)) out.push(diag(f, lineOfPath(y, [i]), 'error', 'ANS070', 'Play without "hosts".'));
      const handlers = new Set<string>();
      for (const h of asArray<any>(pl.handlers)) {
        if (h?.name) handlers.add(str(h.name));
        asArray(h?.listen).forEach((l) => handlers.add(str(l)));
      }
      for (const key of ['pre_tasks', 'tasks', 'post_tasks', 'handlers']) checkTasks(pl[key], [i, key], handlers);
      for (const [k, v] of Object.entries(isObj(pl.vars) ? pl.vars : {}))
        if (looksLikeSecretName(k) && typeof v === 'string' && v && !isPlaceholderValue(v) && !v.startsWith('$ANSIBLE_VAULT') && !/^\{\{/.test(v))
          out.push(diag(f, lineOfPath(y, [i, 'vars', k]), 'warning', 'ANS030', `Plain-text "${k}": encrypt it with ansible-vault.`));
    } else {
      // tasks file (role): the list itself holds tasks
      checkTasks([pl], [i], new Set(['*']));
    }
  });
  if (!isPlaybookData(data)) {
    // role tasks files hold bare tasks; notify cannot be checked here.
    return out.filter((d) => d.rule !== 'ANS063');
  }
  return out;
}

export function ansibleGraph(file: SourceFile): Graph {
  const p = parseYaml(file.content);
  const y: YDoc | undefined = p.docs[0];
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  const data = y?.data;
  const f = file.path;
  const pls = plays(data);
  pls.forEach((pl, pi) => {
    const pBase: (string | number)[] = pl.__tasksFile ? [] : [pi];
    let prev: string | null = null;
    const link = (id: string, label?: string) => {
      if (prev) edges.push(mkEdge(prev, id, { kind: 'flow', label }));
      prev = id;
    };
    if (!pl.__tasksFile) {
      if (pl.import_playbook) {
        nodes.push(mkNode({ id: `play:${pi}`, label: str(pl.import_playbook), kind: 'import_playbook', category: 'pipeline', file: f, line: lineOfPath(y!, [pi]), meta: {} }));
        return;
      }
      const hostsId = `hosts:${str(pl.hosts)}`;
      if (!nodes.some((n) => n.id === hostsId))
        nodes.push(mkNode({ id: hostsId, label: str(pl.hosts), kind: 'inventory group', category: 'external', file: f, line: lineOfPath(y!, [pi, 'hosts']), meta: {} }));
      const tasksN = ['pre_tasks', 'tasks', 'post_tasks'].reduce((a, k) => a + asArray(pl[k]).length, 0);
      nodes.push(mkNode({ id: `play:${pi}`, label: str(pl.name) || `play ${pi + 1}`, kind: 'play', category: 'pipeline', file: f, line: lineOfPath(y!, [pi]), meta: { hosts: str(pl.hosts), become: pl.become ? 'yes' : '', connection: str(pl.connection), tasks: String(tasksN), roles: String(asArray(pl.roles).length), handlers: String(asArray(pl.handlers).length) }, extra: JSON.stringify(pl.vars ?? {}) }));
      edges.push(mkEdge(hostsId, `play:${pi}`, { kind: 'flow' }));
      prev = `play:${pi}`;
    }
    const addTasks = (key: string) => {
      const list = pl.__tasksFile ? pl.tasks : pl[key];
      for (const t of flattenTasks(list, [...pBase, ...(pl.__tasksFile ? [] : [key])])) {
        const id = `task:${pi}:${t.path.join('.')}`;
        nodes.push(mkNode({ id, label: t.name || t.module, kind: t.module, category: moduleCategory(t.module), file: f, line: lineOfPath(y!, t.path), meta: { phase: key === 'tasks' ? '' : key, when: str(t.task.when), loop: t.task.loop || t.task.with_items ? 'yes' : '', become: t.task.become ? 'yes' : '', tags: asArray(t.task.tags).join(', ') }, extra: JSON.stringify(t.task) }));
        link(id);
        for (const n of asArray<string>(t.task.notify)) edges.push(mkEdge(id, `handler:${pi}:${str(n)}`, { kind: 'ref', label: 'notify', dashed: true }));
      }
    };
    if (!pl.__tasksFile) {
      addTasks('pre_tasks');
      for (const r of asArray<any>(pl.roles)) {
        const rn = isObj(r) ? str(r.role ?? r.name) : str(r);
        const idx = asArray<any>(pl.roles).indexOf(r);
        const id = `role:${pi}:${rn}`;
        nodes.push(mkNode({ id, label: rn, kind: 'role', category: 'compute', file: f, line: lineOfPath(y!, [pi, 'roles', idx]), meta: { tags: isObj(r) ? asArray(r.tags).join(', ') : '' } }));
        link(id);
      }
    }
    addTasks('tasks');
    if (!pl.__tasksFile) {
      addTasks('post_tasks');
      asArray<any>(pl.handlers).forEach((h, hi) => {
        if (!isObj(h) || !h.name) return;
        nodes.push(mkNode({ id: `handler:${pi}:${str(h.name)}`, label: str(h.name), kind: `handler · ${moduleOf(h) ?? ''}`, category: 'compute', file: f, line: lineOfPath(y!, [pi, 'handlers', hi]), meta: {} }));
      });
    }
  });
  const ids = new Set(nodes.map((n) => n.id));
  return { title: 'Ansible', nodes, edges: dedupeEdges(edges.filter((e) => ids.has(e.source) && ids.has(e.target))), notes: [`${pls.length} play(s)`] };
}

// ---------------------------------------------------------------------------
// Inventory
// ---------------------------------------------------------------------------

export function ansibleInventoryGraph(file: SourceFile): Graph {
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  const f = file.path;
  const addGroup = (name: string, line: number, vars = 0) => {
    const id = `grp:${name}`;
    if (!nodes.some((n) => n.id === id)) nodes.push(mkNode({ id, label: name, kind: 'group', category: 'external', file: f, line, meta: { vars: vars ? String(vars) : '' } }));
    return id;
  };
  const addHost = (name: string, line: number, vars: any = {}) => {
    const id = `host:${name}`;
    if (!nodes.some((n) => n.id === id)) nodes.push(mkNode({ id, label: name, kind: 'host', category: 'compute', file: f, line, meta: { ansible_host: str(vars?.ansible_host), user: str(vars?.ansible_user) } }));
    return id;
  };
  const looksYaml = /^\s*(all|[\w-]+)\s*:\s*$/m.test(file.content) && !/^\s*\[/m.test(file.content);
  if (looksYaml) {
    const p = parseYaml(file.content);
    const y = p.docs[0];
    const walk = (name: string, g: any, path: (string | number)[]) => {
      const gid = addGroup(name, lineOfPath(y, path), isObj(g?.vars) ? Object.keys(g.vars).length : 0);
      for (const h of Object.keys(isObj(g?.hosts) ? g.hosts : {})) edges.push(mkEdge(gid, addHost(h, lineOfPath(y, [...path, 'hosts', h]), g.hosts[h]), { kind: 'flow' }));
      for (const c of Object.keys(isObj(g?.children) ? g.children : {})) {
        edges.push(mkEdge(gid, walk(c, g.children[c], [...path, 'children', c]), { kind: 'flow' }));
      }
      return gid;
    };
    if (isObj(y?.data)) for (const [k, v] of Object.entries(y.data)) walk(k, v, [k]);
  } else {
    let cur = '';
    let mode: 'hosts' | 'children' | 'vars' = 'hosts';
    file.content.split(/\r?\n/).forEach((raw, i) => {
      const line = raw.replace(/[#;].*$/, '').trim();
      if (!line) return;
      const g = /^\[([^\]:]+)(?::(children|vars))?\]$/.exec(line);
      if (g) {
        cur = g[1];
        mode = (g[2] as 'children' | 'vars') ?? 'hosts';
        addGroup(cur, i + 1);
        return;
      }
      if (!cur) cur = 'ungrouped', addGroup(cur, i + 1);
      if (mode === 'vars') return;
      const name = line.split(/\s+/)[0];
      if (mode === 'children') edges.push(mkEdge(`grp:${cur}`, addGroup(name, i + 1), { kind: 'flow' }));
      else {
        const vars: Record<string, string> = {};
        for (const kv of line.split(/\s+/).slice(1)) { const [k, ...v] = kv.split('='); vars[k] = v.join('='); }
        edges.push(mkEdge(`grp:${cur}`, addHost(name, i + 1, vars), { kind: 'flow' }));
      }
    });
  }
  return { title: 'Ansible inventory', nodes, edges: dedupeEdges(edges), notes: [`${nodes.filter((n) => n.kind === 'host').length} host(s)`, `${nodes.filter((n) => n.kind === 'group').length} group(s)`] };
}
