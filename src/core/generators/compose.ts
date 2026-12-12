import { file, image, slug } from './common';
import type { GenOptions, Recipe } from './common';

export const composeRecipe: Recipe = {
  id: 'compose',
  title: 'Docker Compose stack',
  group: 'Containers',
  description: 'App + database + cache + reverse proxy on isolated networks, with healthchecks, secrets and resource limits.',
  options: ['appName', 'port', 'db', 'cache', 'proxy', 'registry', 'imageTag'],
  generate(o: GenOptions) {
    const app = slug(o.appName);
    const dbUrl = o.db === 'postgres' ? `postgres://${app}:\${DB_PASSWORD}@db:5432/${app}` : o.db === 'mysql' ? `mysql://${app}:\${DB_PASSWORD}@db:3306/${app}` : '';
    const deps: string[] = [];
    if (o.db !== 'none') deps.push('db');
    if (o.cache) deps.push('cache');
    const depends = deps.length
      ? `    depends_on:\n${deps.map((d) => `      ${d}:\n        condition: ${d === 'cache' ? 'service_started' : 'service_healthy'}`).join('\n')}\n`
      : '';
    const appPortBinding = o.proxy ? `    expose:\n      - "${o.port}"\n` : `    ports:\n      - "127.0.0.1:${o.port}:${o.port}"\n`;
    const appNetworks = o.proxy ? '[frontend, backend]' : '[backend]';
    const parts: string[] = [];
    parts.push(`name: ${app}

x-hardening: &hardening
  read_only: true
  cap_drop: [ALL]
  security_opt:
    - no-new-privileges:true
  restart: unless-stopped

services:
  app:
    <<: *hardening
    image: ${image(o)}:\${APP_TAG:-${o.imageTag}}
    build:
      context: .
      target: runtime
    environment:
      NODE_ENV: production
      PORT: "${o.port}"
${dbUrl ? `      DATABASE_URL: ${dbUrl}\n` : ''}${o.cache ? '      REDIS_URL: redis://cache:6379\n' : ''}${appPortBinding}    tmpfs:
      - /tmp
    healthcheck:
      test: ["CMD-SHELL", "wget -qO- http://127.0.0.1:${o.port}/health || exit 1"]
      interval: 15s
      timeout: 3s
      retries: 5
      start_period: 20s
    deploy:
      resources:
        limits:
          cpus: "1.0"
          memory: 512M
${depends}    networks: ${appNetworks}`);
    if (o.db === 'postgres')
      parts.push(`
  db:
    image: postgres:16-alpine
    <<: *hardening
    read_only: false
    environment:
      POSTGRES_USER: ${app}
      POSTGRES_DB: ${app}
      POSTGRES_PASSWORD_FILE: /run/secrets/db_password
    secrets:
      - db_password
    volumes:
      - dbdata:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U ${app} -d ${app}"]
      interval: 10s
      timeout: 3s
      retries: 5
    deploy:
      resources:
        limits:
          memory: 1G
    networks: [backend]`);
    if (o.db === 'mysql')
      parts.push(`
  db:
    image: mysql:8.4
    <<: *hardening
    read_only: false
    environment:
      MYSQL_DATABASE: ${app}
      MYSQL_USER: ${app}
      MYSQL_PASSWORD_FILE: /run/secrets/db_password
      MYSQL_ROOT_PASSWORD_FILE: /run/secrets/db_root_password
    secrets:
      - db_password
      - db_root_password
    volumes:
      - dbdata:/var/lib/mysql
    healthcheck:
      test: ["CMD", "mysqladmin", "ping", "-h", "127.0.0.1"]
      interval: 10s
      timeout: 3s
      retries: 5
    deploy:
      resources:
        limits:
          memory: 1G
    networks: [backend]`);
    if (o.cache)
      parts.push(`
  cache:
    image: redis:7-alpine
    <<: *hardening
    command: ["redis-server", "--save", "60", "1", "--appendonly", "no"]
    volumes:
      - cachedata:/data
    healthcheck:
      test: ["CMD", "redis-cli", "ping"]
      interval: 10s
      timeout: 3s
      retries: 5
    deploy:
      resources:
        limits:
          memory: 256M
    networks: [backend]`);
    if (o.proxy)
      parts.push(`
  proxy:
    image: nginxinc/nginx-unprivileged:1.27-alpine
    <<: *hardening
    ports:
      - "80:8080"
    volumes:
      - ./nginx.conf:/etc/nginx/conf.d/default.conf:ro
    tmpfs:
      - /tmp
    depends_on:
      app:
        condition: service_healthy
    healthcheck:
      test: ["CMD-SHELL", "wget -qO- http://127.0.0.1:8080/health || exit 1"]
      interval: 15s
      timeout: 3s
      retries: 5
    deploy:
      resources:
        limits:
          memory: 128M
    networks: [frontend]`);
    const nets = `
networks:
${o.proxy ? '  frontend:\n' : ''}  backend:
    internal: true
`;
    const vols = [o.db !== 'none' ? '  dbdata:' : '', o.cache ? '  cachedata:' : ''].filter(Boolean);
    const secrets: string[] = [];
    if (o.db !== 'none') secrets.push('  db_password:\n    file: ./secrets/db_password.txt');
    if (o.db === 'mysql') secrets.push('  db_root_password:\n    file: ./secrets/db_root_password.txt');
    const compose = parts.join('\n') + '\n' + nets + (vols.length ? `\nvolumes:\n${vols.join('\n')}\n` : '') + (secrets.length ? `\nsecrets:\n${secrets.join('\n')}\n` : '');

    const files = [
      file('docker-compose.yml', compose),
      file('docker-compose.override.yml', `# Local development overrides (loaded automatically by "docker compose up").
services:
  app:
    read_only: false
    environment:
      NODE_ENV: development
    ports:
      - "127.0.0.1:${o.port}:${o.port}"
`),
      file('.env.example', `# Copy to .env — never commit the real file.\nAPP_TAG=${o.imageTag}\nDB_PASSWORD=change-me\n`),
    ];
    if (o.db !== 'none')
      files.push(file('secrets/README.md', `# Secrets\n\nCreate the secret files referenced by docker-compose.yml (they are git-ignored):\n\n\`\`\`bash\nmkdir -p secrets\nopenssl rand -base64 32 > secrets/db_password.txt\n${o.db === 'mysql' ? 'openssl rand -base64 32 > secrets/db_root_password.txt\n' : ''}chmod 600 secrets/*.txt\n\`\`\`\n\nFor production use Docker Swarm / Kubernetes secrets or a manager (Vault, AWS Secrets Manager).`));
    if (o.proxy)
      files.push(file('nginx.conf', `upstream app {\n  server app:${o.port};\n}\n\nserver {\n  listen 8080;\n  server_tokens off;\n\n  location /health {\n    access_log off;\n    return 200 "ok";\n  }\n\n  location / {\n    proxy_pass http://app;\n    proxy_set_header Host $host;\n    proxy_set_header X-Real-IP $remote_addr;\n    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;\n    proxy_set_header X-Forwarded-Proto $scheme;\n  }\n}`));
    return files;
  },
};
