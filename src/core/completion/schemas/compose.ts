import type { SNode } from '../types';
import { bool, en, free, int, map, named, str, strs } from '../dsl';

const healthcheck = map('How Docker checks the container is healthy.', {
  test: strs('Command to run, e.g. ["CMD", "curl", "-f", "http://localhost"]', { snippet: 'test: ["CMD", "${1:curl}", "-f", "${2:http://localhost:8080/health}"]' }),
  interval: str('Time between checks.', { examples: ['10s', '30s'] }),
  timeout: str('Max time for one check.', { examples: ['3s', '5s'] }),
  retries: int('Failures before "unhealthy".'),
  start_period: str('Grace period before failures count.', { examples: ['10s', '30s'] }),
  disable: bool('Disable the image healthcheck.'),
});

export const composeService: SNode = map('A service (one container definition).', {
  image: str('Image to run, e.g. postgres:16-alpine. Pin a version.'),
  build: map('Build the image from source.', {
    context: str('Build context directory.', { examples: ['.', './app'] }),
    dockerfile: str('Dockerfile path.'),
    target: str('Multi-stage target.'),
    args: free('Build arguments.'),
    cache_from: strs('Images used as cache.'),
    platforms: strs('Target platforms.'),
  }),
  container_name: str('Fixed container name (prevents scaling).'),
  command: str('Override the default command.'),
  entrypoint: str('Override the entrypoint.'),
  environment: free('Environment variables. Never inline real secrets.'),
  env_file: strs('Files with environment variables.'),
  ports: strs('Published ports "HOST:CONTAINER". Bind to 127.0.0.1 for private services.', { snippet: 'ports:\n  - "${1:127.0.0.1:8080}:${2:8080}"' }),
  expose: strs('Ports exposed to other services only.'),
  volumes: strs('Mounts: named volume, bind mount or tmpfs.', { dyn: 'compose:volumes' }),
  depends_on: map('Startup ordering. Use condition: service_healthy with a healthcheck.', {}, { any: map('', { condition: en('When to consider the dependency ready.', ['service_started', 'service_healthy', 'service_completed_successfully']), restart: bool('') }), list: { dyn: 'compose:services' } }),
  networks: strs('Networks the service joins.', { dyn: 'compose:networks' }),
  network_mode: str('Network mode (host, none, service:name).', { examples: ['host', 'none', 'bridge'] }),
  restart: en('Restart policy.', ['no', 'always', 'on-failure', 'unless-stopped']),
  healthcheck,
  deploy: map('Swarm / Compose deploy options (limits, replicas).', {
    replicas: int('Number of containers.'),
    resources: map('CPU & memory.', {
      limits: map('Hard limits.', { cpus: str('e.g. "0.50"'), memory: str('e.g. 256M') }),
      reservations: map('Guaranteed resources.', { cpus: str(''), memory: str('') }),
    }),
    restart_policy: map('Restart policy.', { condition: en('', ['none', 'on-failure', 'any']), delay: str(''), max_attempts: int(''), window: str('') }),
    update_config: map('Rolling update.', { parallelism: int(''), delay: str(''), order: en('', ['start-first', 'stop-first']) }),
  }),
  user: str('User to run as (non-root recommended).', { examples: ['1000:1000', 'node', 'nobody'] }),
  working_dir: str('Working directory.'),
  privileged: bool('Grants nearly full host access. Avoid.'),
  read_only: bool('Read-only root filesystem (recommended).'),
  cap_drop: strs('Drop Linux capabilities.', { snippet: 'cap_drop:\n  - ALL' }),
  cap_add: strs('Add Linux capabilities.'),
  security_opt: strs('Security options.', { snippet: 'security_opt:\n  - no-new-privileges:true' }),
  tmpfs: strs('Temporary in-memory mounts.'),
  labels: free('Metadata labels.'),
  logging: map('Logging driver.', { driver: str(''), options: free('') }),
  extra_hosts: strs('Extra /etc/hosts entries.'),
  dns: strs('Custom DNS servers.'),
  hostname: str('Container hostname.'),
  pull_policy: en('When to pull images.', ['always', 'never', 'missing', 'build']),
  platform: str('Target platform, e.g. linux/amd64.'),
  profiles: strs('Activate with --profile.'),
  stdin_open: bool(''),
  tty: bool(''),
  stop_grace_period: str('Time to wait before SIGKILL.', { examples: ['10s', '30s'] }),
  secrets: strs('Secrets mounted in /run/secrets.', { dyn: 'compose:secrets' }),
  configs: strs('Configs to mount.'),
  links: strs('Legacy links (prefer networks).'),
  sysctls: free('Kernel parameters.'),
  ulimits: free('Resource limits.'),
  init: bool('Run an init process (tini) as PID 1.'),
  mem_limit: str('Memory limit (legacy, prefer deploy.resources).'),
});

const svc = (label: string, body: string, doc: string) => ({ label, body, doc });

export const composeSchema: SNode = map('Docker Compose file', {
  name: str('Project name.'),
  services: named('Containers that make up your app.', composeService, {
    snippets: [
      svc('service: postgres', 'db:\n  image: postgres:16-alpine\n  environment:\n    POSTGRES_PASSWORD_FILE: /run/secrets/db_password\n    POSTGRES_DB: ${1:app}\n  volumes:\n    - dbdata:/var/lib/postgresql/data\n  healthcheck:\n    test: ["CMD-SHELL", "pg_isready -U postgres"]\n    interval: 10s\n    retries: 5\n  restart: unless-stopped\n  networks: [backend]', 'PostgreSQL with healthcheck and a named volume'),
      svc('service: redis', 'cache:\n  image: redis:7-alpine\n  command: ["redis-server", "--save", "60", "1"]\n  volumes:\n    - redisdata:/data\n  healthcheck:\n    test: ["CMD", "redis-cli", "ping"]\n    interval: 10s\n  restart: unless-stopped\n  networks: [backend]', 'Redis with persistence'),
      svc('service: nginx', 'proxy:\n  image: nginx:1.27-alpine\n  ports:\n    - "80:80"\n  volumes:\n    - ./nginx.conf:/etc/nginx/nginx.conf:ro\n  depends_on: [${1:app}]\n  restart: unless-stopped\n  networks: [frontend]', 'Nginx reverse proxy'),
      svc('service: app (build)', '${1:app}:\n  build:\n    context: .\n    target: runtime\n  ports:\n    - "127.0.0.1:${2:3000}:${2:3000}"\n  environment:\n    NODE_ENV: production\n  read_only: true\n  cap_drop: [ALL]\n  security_opt:\n    - no-new-privileges:true\n  healthcheck:\n    test: ["CMD", "wget", "-qO-", "http://localhost:${2:3000}/health"]\n    interval: 15s\n  restart: unless-stopped\n  networks: [frontend, backend]', 'Hardened application service'),
      svc('service: mysql', 'mysql:\n  image: mysql:8.4\n  environment:\n    MYSQL_ROOT_PASSWORD_FILE: /run/secrets/mysql_root\n  volumes:\n    - mysqldata:/var/lib/mysql\n  healthcheck:\n    test: ["CMD", "mysqladmin", "ping", "-h", "localhost"]\n    interval: 10s\n  restart: unless-stopped', 'MySQL 8'),
      svc('service: prometheus + grafana', 'prometheus:\n  image: prom/prometheus:v2.54.1\n  volumes:\n    - ./prometheus.yml:/etc/prometheus/prometheus.yml:ro\n  restart: unless-stopped', 'Prometheus'),
    ],
  }),
  networks: named('Networks.', map('', { driver: str('Network driver.', { examples: ['bridge', 'overlay'] }), internal: bool('No external connectivity.'), external: bool('Created outside Compose.'), attachable: bool(''), name: str(''), ipam: free(''), driver_opts: free('') })),
  volumes: named('Named volumes.', map('', { driver: str(''), external: bool(''), name: str(''), driver_opts: free('') })),
  secrets: named('Secrets.', map('', { file: str('Path to the secret file.'), environment: str(''), external: bool('') })),
  configs: named('Configs.', map('', { file: str(''), external: bool('') })),
  include: strs('Other Compose files to include.'),
});
