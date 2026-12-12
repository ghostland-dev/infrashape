import type { SNode } from '../types';
import { bool, en, free, int, list, map, str, strs } from '../dsl';

interface Mod { doc: string; args: Record<string, SNode>; snippet: string }

const state = (values: string[]) => en('Desired state.', values);

export const ANSIBLE_MODULES: Record<string, Mod> = {
  'ansible.builtin.apt': { doc: 'Manage apt packages.', args: { name: str('Package(s).'), state: state(['present', 'absent', 'latest', 'build-dep', 'fixed']), update_cache: bool(''), cache_valid_time: int('Seconds.'), install_recommends: bool(''), deb: str(''), autoremove: bool('') }, snippet: 'name: ${1:nginx}\n  state: present\n  update_cache: true\n  cache_valid_time: 3600' },
  'ansible.builtin.dnf': { doc: 'Manage dnf packages.', args: { name: str(''), state: state(['present', 'absent', 'latest']), update_cache: bool('') }, snippet: 'name: ${1:nginx}\n  state: present' },
  'ansible.builtin.package': { doc: 'Generic package manager.', args: { name: str(''), state: state(['present', 'absent', 'latest']) }, snippet: 'name: ${1:git}\n  state: present' },
  'ansible.builtin.pip': { doc: 'Manage Python packages.', args: { name: str(''), requirements: str(''), virtualenv: str(''), state: state(['present', 'absent', 'latest']) }, snippet: 'name: ${1:requests}\n  virtualenv: ${2:/opt/venv}' },
  'ansible.builtin.copy': { doc: 'Copy a file to the target.', args: { src: str(''), dest: str(''), content: str(''), owner: str(''), group: str(''), mode: str('Quote it: "0644".'), backup: bool(''), validate: str('') }, snippet: 'src: ${1:file}\n  dest: ${2:/etc/file}\n  owner: root\n  group: root\n  mode: "0644"' },
  'ansible.builtin.template': { doc: 'Render a Jinja2 template.', args: { src: str(''), dest: str(''), owner: str(''), group: str(''), mode: str('Quote it: "0644".'), validate: str(''), backup: bool('') }, snippet: 'src: ${1:app.conf.j2}\n  dest: ${2:/etc/app.conf}\n  owner: root\n  group: root\n  mode: "0644"' },
  'ansible.builtin.file': { doc: 'Manage files, directories and links.', args: { path: str(''), state: state(['file', 'directory', 'link', 'absent', 'touch', 'hard']), owner: str(''), group: str(''), mode: str('Quote it: "0755".'), recurse: bool(''), src: str('') }, snippet: 'path: ${1:/opt/app}\n  state: directory\n  owner: ${2:root}\n  mode: "0755"' },
  'ansible.builtin.lineinfile': { doc: 'Ensure a line is in a file.', args: { path: str(''), line: str(''), regexp: str(''), state: state(['present', 'absent']), create: bool(''), insertafter: str(''), backup: bool('') }, snippet: 'path: ${1:/etc/file}\n  regexp: "${2:^key=}"\n  line: "${3:key=value}"' },
  'ansible.builtin.blockinfile': { doc: 'Insert a block of text.', args: { path: str(''), block: str(''), marker: str(''), state: state(['present', 'absent']) }, snippet: 'path: ${1:/etc/file}\n  block: |\n    ${2:content}' },
  'ansible.builtin.service': { doc: 'Manage services.', args: { name: str(''), state: state(['started', 'stopped', 'restarted', 'reloaded']), enabled: bool('') }, snippet: 'name: ${1:nginx}\n  state: started\n  enabled: true' },
  'ansible.builtin.systemd': { doc: 'Manage systemd units.', args: { name: str(''), state: state(['started', 'stopped', 'restarted', 'reloaded']), enabled: bool(''), daemon_reload: bool(''), masked: bool('') }, snippet: 'name: ${1:app}\n  state: started\n  enabled: true\n  daemon_reload: true' },
  'ansible.builtin.user': { doc: 'Manage users.', args: { name: str(''), state: state(['present', 'absent']), shell: str(''), groups: str(''), append: bool(''), create_home: bool(''), system: bool(''), password: str('Use a hashed password from vault.'), uid: int('') }, snippet: 'name: ${1:app}\n  shell: /usr/sbin/nologin\n  system: true\n  create_home: false' },
  'ansible.builtin.group': { doc: 'Manage groups.', args: { name: str(''), state: state(['present', 'absent']), gid: int(''), system: bool('') }, snippet: 'name: ${1:app}\n  state: present' },
  'ansible.builtin.git': { doc: 'Clone a git repository.', args: { repo: str(''), dest: str(''), version: str('Tag, branch or commit.'), force: bool(''), depth: int('') }, snippet: 'repo: ${1:https://github.com/org/repo.git}\n  dest: ${2:/opt/app}\n  version: ${3:v1.0.0}' },
  'ansible.builtin.get_url': { doc: 'Download a file.', args: { url: str(''), dest: str(''), checksum: str('Always set one.'), mode: str(''), validate_certs: bool('') }, snippet: 'url: ${1:https://example.com/file.tgz}\n  dest: ${2:/tmp/file.tgz}\n  checksum: "sha256:${3:...}"\n  mode: "0644"' },
  'ansible.builtin.uri': { doc: 'Interact with web services.', args: { url: str(''), method: en('', ['GET', 'POST', 'PUT', 'DELETE', 'HEAD']), status_code: str(''), body: str(''), body_format: en('', ['json', 'form-urlencoded', 'raw']), headers: free(''), return_content: bool(''), validate_certs: bool('') }, snippet: 'url: ${1:http://localhost/health}\n  status_code: 200' },
  'ansible.builtin.command': { doc: 'Run a command (no shell). Prefer a dedicated module.', args: { cmd: str(''), chdir: str(''), creates: str('Skip if this exists.'), removes: str('') }, snippet: 'cmd: ${1:/usr/bin/true}\n  creates: ${2:/path/marker}' },
  'ansible.builtin.shell': { doc: 'Run a shell command. Prefer a dedicated module.', args: { cmd: str(''), chdir: str(''), creates: str(''), executable: str('') }, snippet: 'cmd: ${1:echo ok}\n  creates: ${2:/path/marker}' },
  'ansible.builtin.debug': { doc: 'Print a message or variable.', args: { msg: str(''), var: str(''), verbosity: int('') }, snippet: 'msg: "${1:message}"' },
  'ansible.builtin.set_fact': { doc: 'Set host facts.', args: {}, snippet: '${1:key}: ${2:value}' },
  'ansible.builtin.assert': { doc: 'Assert conditions.', args: { that: strs(''), fail_msg: str(''), success_msg: str('') }, snippet: 'that:\n    - ${1:condition}\n  fail_msg: "${2:failed}"' },
  'ansible.builtin.fail': { doc: 'Fail with a message.', args: { msg: str('') }, snippet: 'msg: "${1:reason}"' },
  'ansible.builtin.stat': { doc: 'Check a file.', args: { path: str(''), get_checksum: bool('') }, snippet: 'path: ${1:/path}' },
  'ansible.builtin.wait_for': { doc: 'Wait for a port, file or state.', args: { host: str(''), port: int(''), path: str(''), state: en('', ['started', 'stopped', 'present', 'absent', 'drained']), timeout: int(''), delay: int('') }, snippet: 'port: ${1:80}\n  timeout: 60' },
  'ansible.builtin.unarchive': { doc: 'Unpack an archive.', args: { src: str(''), dest: str(''), remote_src: bool(''), creates: str(''), checksum: str('') }, snippet: 'src: ${1:file.tgz}\n  dest: ${2:/opt}' },
  'ansible.builtin.cron': { doc: 'Manage cron jobs.', args: { name: str(''), job: str(''), minute: str(''), hour: str(''), user: str(''), state: state(['present', 'absent']) }, snippet: 'name: ${1:backup}\n  minute: "0"\n  hour: "2"\n  job: "${2:/usr/local/bin/backup}"' },
  'ansible.builtin.reboot': { doc: 'Reboot and wait.', args: { reboot_timeout: int(''), msg: str('') }, snippet: 'reboot_timeout: 600' },
  'ansible.builtin.include_tasks': { doc: 'Include tasks dynamically.', args: {}, snippet: '${1:tasks.yml}' },
  'ansible.builtin.import_tasks': { doc: 'Import tasks statically.', args: {}, snippet: '${1:tasks.yml}' },
  'ansible.builtin.include_role': { doc: 'Include a role dynamically.', args: { name: str(''), tasks_from: str('') }, snippet: 'name: ${1:role}' },
  'ansible.builtin.import_role': { doc: 'Import a role statically.', args: { name: str(''), tasks_from: str('') }, snippet: 'name: ${1:role}' },
  'ansible.posix.firewalld': { doc: 'Manage firewalld.', args: { service: str(''), port: str(''), permanent: bool(''), state: state(['enabled', 'disabled']), immediate: bool('') }, snippet: 'service: ${1:https}\n  permanent: true\n  state: enabled\n  immediate: true' },
  'community.general.ufw': { doc: 'Manage UFW.', args: { rule: en('', ['allow', 'deny', 'limit', 'reject']), port: str(''), proto: en('', ['tcp', 'udp', 'any']), state: state(['enabled', 'disabled', 'reloaded']), policy: en('', ['allow', 'deny', 'reject']) }, snippet: 'rule: allow\n  port: "${1:443}"\n  proto: tcp' },
  'community.docker.docker_container': { doc: 'Manage Docker containers.', args: { name: str(''), image: str(''), state: state(['started', 'stopped', 'present', 'absent']), ports: strs(''), env: free(''), restart_policy: en('', ['no', 'always', 'on-failure', 'unless-stopped']), volumes: strs('') }, snippet: 'name: ${1:app}\n  image: ${2:nginx:1.27-alpine}\n  state: started\n  restart_policy: unless-stopped' },
  'kubernetes.core.k8s': { doc: 'Manage Kubernetes objects.', args: { state: state(['present', 'absent']), definition: free(''), src: str(''), namespace: str('') }, snippet: 'state: present\n  src: ${1:manifest.yaml}' },
  'kubernetes.core.helm': { doc: 'Manage Helm releases.', args: { name: str(''), chart_ref: str(''), release_namespace: str(''), create_namespace: bool(''), values: free(''), state: state(['present', 'absent']) }, snippet: 'name: ${1:release}\n  chart_ref: ${2:repo/chart}\n  release_namespace: ${3:default}\n  create_namespace: true' },
};

const keywords: Record<string, SNode> = {
  name: str('Task name (always set one).'),
  when: str('Condition (a Jinja expression without {{ }}).'),
  loop: str('Loop over a list.'),
  register: str('Store the result in a variable.'),
  notify: strs('Handlers to trigger on change.', { dyn: 'ansible:handlers' }),
  tags: strs(''),
  become: bool('Run with privilege escalation.'),
  become_user: str(''),
  vars: free('Task variables.'),
  changed_when: str('Override the changed status.'),
  failed_when: str('Override the failed status.'),
  ignore_errors: bool('Avoid: prefer failed_when.'),
  no_log: bool('Hide sensitive output.'),
  delegate_to: str(''),
  run_once: bool(''),
  environment: free(''),
  retries: int(''),
  delay: int(''),
  until: str(''),
  check_mode: bool(''),
  block: list('Group tasks (with rescue/always).', {}),
  rescue: list('', {}),
  always: list('', {}),
};

export const ansibleTask: SNode = {
  doc: 'A task',
  keys: {
    ...keywords,
    ...Object.fromEntries(Object.entries(ANSIBLE_MODULES).map(([k, m]) => [k, { doc: m.doc, keys: m.args, snippet: `${k}:\n  ${m.snippet}` } as SNode])),
  },
};

const taskList = list('Tasks.', ansibleTask);

export const ansiblePlay: SNode = map('A play.', {
  name: str('Play name.'),
  hosts: str('Inventory pattern.', { examples: ['all', 'webservers', 'localhost'] }),
  become: bool('Run with privilege escalation.'),
  become_user: str(''),
  gather_facts: bool('Collect facts (disable to speed up).'),
  vars: free('Variables.'),
  vars_files: strs(''),
  roles: list('Roles to apply.', map('', { role: str(''), tags: strs(''), vars: free('') })),
  pre_tasks: taskList,
  tasks: taskList,
  post_tasks: taskList,
  handlers: list('Handlers (run once, at the end).', { ...ansibleTask, keys: { ...ansibleTask.keys!, listen: str('Alias to listen on.') } }),
  environment: free(''),
  connection: en('', ['ssh', 'local', 'winrm', 'docker']),
  serial: str('Rolling batches.', { examples: ['1', '25%'] }),
  strategy: en('', ['linear', 'free', 'debug']),
  any_errors_fatal: bool(''),
  max_fail_percentage: int(''),
  collections: strs(''),
  tags: strs(''),
  check_mode: bool(''),
});

export const ansibleSchema: SNode = { doc: 'Ansible playbook', list: ansiblePlay };

export const ansibleSnippets = {
  play: { label: 'play: web server', body: '- name: ${1:Configure web servers}\n  hosts: ${2:webservers}\n  become: true\n  tasks:\n    - name: Install ${3:nginx}\n      ansible.builtin.apt:\n        name: ${3:nginx}\n        state: present\n        update_cache: true\n      notify: Restart ${3:nginx}\n\n  handlers:\n    - name: Restart ${3:nginx}\n      ansible.builtin.service:\n        name: ${3:nginx}\n        state: restarted', doc: 'Play with a handler' },
  hardening: { label: 'play: SSH hardening', body: '- name: Harden SSH\n  hosts: all\n  become: true\n  tasks:\n    - name: Disable root login and passwords\n      ansible.builtin.lineinfile:\n        path: /etc/ssh/sshd_config\n        regexp: "^#?{{ item.key }}"\n        line: "{{ item.key }} {{ item.value }}"\n        validate: "sshd -t -f %s"\n      loop:\n        - { key: PermitRootLogin, value: "no" }\n        - { key: PasswordAuthentication, value: "no" }\n      notify: Restart sshd\n\n  handlers:\n    - name: Restart sshd\n      ansible.builtin.service:\n        name: sshd\n        state: restarted', doc: 'CIS-style SSH hardening' },
};
