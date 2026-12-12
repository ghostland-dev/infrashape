import { file, slug } from './common';
import type { GenOptions, Recipe } from './common';

export const ansibleRecipe: Recipe = {
  id: 'ansible',
  title: 'Ansible project (roles, hardening)',
  group: 'Infrastructure as Code',
  description: 'Standard layout with inventory, group_vars, roles (common, SSH/OS hardening, Docker, app), ansible-lint config and a Makefile.',
  options: ['appName', 'port', 'ansibleHardening', 'ansibleDocker', 'registry', 'imageTag'],
  generate(o: GenOptions) {
    const n = slug(o.appName);
    const roles = ['common', ...(o.ansibleHardening ? ['hardening'] : []), ...(o.ansibleDocker ? ['docker'] : []), 'app'];
    const files = [
      file('ansible/ansible.cfg', `[defaults]
inventory = inventory/production.yml
roles_path = roles
host_key_checking = True
retry_files_enabled = False
interpreter_python = auto_silent
stdout_callback = yaml
forks = 20

[privilege_escalation]
become = True
become_method = sudo

[ssh_connection]
pipelining = True`),
      file('ansible/inventory/production.yml', `all:
  children:
    app:
      hosts:
        app1:
          ansible_host: 10.0.1.10
        app2:
          ansible_host: 10.0.1.11
  vars:
    ansible_user: deploy
    ansible_python_interpreter: /usr/bin/python3`),
      file('ansible/group_vars/all.yml', `---
app_name: ${n}
app_port: ${o.port}
app_image: ${o.registry.replace(/\/$/, '')}/${n}
app_tag: "${o.imageTag}"
common_packages:
  - ca-certificates
  - curl
  - unattended-upgrades
  - chrony
  - ufw`),
      file('ansible/site.yml', `---
- name: Configure ${n} servers
  hosts: app
  become: true
  roles:
${roles.map((r) => `    - ${r}`).join('\n')}`),
      file('ansible/requirements.yml', `---
collections:
  - name: ansible.posix
    version: ">=1.5.0"
  - name: community.general
    version: ">=9.0.0"
${o.ansibleDocker ? '  - name: community.docker\n    version: ">=3.10.0"\n' : ''}`),
      file('ansible/.ansible-lint', `---
profile: production
exclude_paths:
  - .git/
  - .github/
skip_list: []
`),
      file('ansible/Makefile', `.PHONY: deps lint check apply\n\ndeps:\n\tansible-galaxy collection install -r requirements.yml\n\nlint:\n\tansible-lint\n\ncheck:\n\tansible-playbook site.yml --check --diff\n\napply:\n\tansible-playbook site.yml\n`),
      file('ansible/roles/common/tasks/main.yml', `---
- name: Install base packages
  ansible.builtin.apt:
    name: "{{ common_packages }}"
    state: present
    update_cache: true
    cache_valid_time: 3600

- name: Enable automatic security updates
  ansible.builtin.copy:
    dest: /etc/apt/apt.conf.d/20auto-upgrades
    content: |
      APT::Periodic::Update-Package-Lists "1";
      APT::Periodic::Unattended-Upgrade "1";
    owner: root
    group: root
    mode: "0644"

- name: Ensure time synchronisation is running
  ansible.builtin.service:
    name: chrony
    state: started
    enabled: true

- name: Allow SSH through the firewall
  community.general.ufw:
    rule: limit
    port: "22"
    proto: tcp

- name: Allow the application port through the firewall
  community.general.ufw:
    rule: allow
    port: "{{ app_port | string }}"
    proto: tcp

- name: Enable the firewall (deny by default)
  community.general.ufw:
    state: enabled
    policy: deny`),
      file('ansible/roles/common/handlers/main.yml', `---
- name: Restart chrony
  ansible.builtin.service:
    name: chrony
    state: restarted`),
      file('ansible/roles/app/defaults/main.yml', `---
app_env: {}`),
      file('ansible/roles/app/tasks/main.yml', o.ansibleDocker
        ? `---
- name: Create the application user
  ansible.builtin.user:
    name: "{{ app_name }}"
    system: true
    shell: /usr/sbin/nologin
    create_home: false

- name: Run the application container
  community.docker.docker_container:
    name: "{{ app_name }}"
    image: "{{ app_image }}:{{ app_tag }}"
    state: started
    restart_policy: unless-stopped
    read_only: true
    cap_drop:
      - ALL
    security_opts:
      - no-new-privileges:true
    published_ports:
      - "{{ app_port }}:{{ app_port }}"
    env: "{{ app_env }}"
    pull: true`
        : `---
- name: Create the application user
  ansible.builtin.user:
    name: "{{ app_name }}"
    system: true
    shell: /usr/sbin/nologin
    create_home: false

- name: Install the systemd unit
  ansible.builtin.template:
    src: app.service.j2
    dest: "/etc/systemd/system/{{ app_name }}.service"
    owner: root
    group: root
    mode: "0644"
  notify: Restart application

- name: Ensure the application is running
  ansible.builtin.systemd:
    name: "{{ app_name }}"
    state: started
    enabled: true
    daemon_reload: true`),
      file('ansible/roles/app/handlers/main.yml', `---
- name: Restart application
  ansible.builtin.systemd:
    name: "{{ app_name }}"
    state: restarted`),
    ];
    if (!o.ansibleDocker)
      files.push(file('ansible/roles/app/templates/app.service.j2', `[Unit]\nDescription={{ app_name }}\nAfter=network-online.target\nWants=network-online.target\n\n[Service]\nUser={{ app_name }}\nExecStart=/opt/{{ app_name }}/bin/{{ app_name }}\nRestart=on-failure\nNoNewPrivileges=true\nProtectSystem=strict\nProtectHome=true\nPrivateTmp=true\n\n[Install]\nWantedBy=multi-user.target`));
    if (o.ansibleHardening) {
      files.push(
        file('ansible/roles/hardening/tasks/main.yml', `---
- name: Harden the SSH daemon
  ansible.builtin.lineinfile:
    path: /etc/ssh/sshd_config
    regexp: "^#?{{ item.key }}\\\\s"
    line: "{{ item.key }} {{ item.value }}"
    validate: "/usr/sbin/sshd -t -f %s"
    mode: "0600"
  loop:
    - { key: PermitRootLogin, value: "no" }
    - { key: PasswordAuthentication, value: "no" }
    - { key: X11Forwarding, value: "no" }
    - { key: MaxAuthTries, value: "3" }
    - { key: ClientAliveInterval, value: "300" }
  notify: Restart sshd

- name: Apply kernel network hardening
  ansible.posix.sysctl:
    name: "{{ item.key }}"
    value: "{{ item.value }}"
    sysctl_set: true
    state: present
    reload: true
  loop:
    - { key: net.ipv4.conf.all.rp_filter, value: "1" }
    - { key: net.ipv4.conf.all.accept_redirects, value: "0" }
    - { key: net.ipv4.tcp_syncookies, value: "1" }
    - { key: kernel.kptr_restrict, value: "2" }

- name: Install fail2ban
  ansible.builtin.apt:
    name: fail2ban
    state: present

- name: Ensure fail2ban is running
  ansible.builtin.service:
    name: fail2ban
    state: started
    enabled: true`),
        file('ansible/roles/hardening/handlers/main.yml', `---
- name: Restart sshd
  ansible.builtin.service:
    name: ssh
    state: restarted`),
      );
    }
    if (o.ansibleDocker) {
      files.push(
        file('ansible/roles/docker/tasks/main.yml', `---
- name: Install Docker prerequisites
  ansible.builtin.apt:
    name:
      - ca-certificates
      - gnupg
    state: present
    update_cache: true

- name: Install Docker Engine from the distribution repository
  ansible.builtin.apt:
    name: docker.io
    state: present

- name: Configure the Docker daemon
  ansible.builtin.copy:
    dest: /etc/docker/daemon.json
    content: |
      {
        "log-driver": "json-file",
        "log-opts": { "max-size": "10m", "max-file": "3" },
        "no-new-privileges": true,
        "live-restore": true
      }
    owner: root
    group: root
    mode: "0644"
  notify: Restart docker

- name: Ensure Docker is running
  ansible.builtin.service:
    name: docker
    state: started
    enabled: true`),
        file('ansible/roles/docker/handlers/main.yml', `---
- name: Restart docker
  ansible.builtin.service:
    name: docker
    state: restarted`),
      );
    }
    return files;
  },
};
