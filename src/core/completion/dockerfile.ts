import type { Suggestion } from './types';

const INSTRUCTIONS: [string, string, string][] = [
  ['FROM', 'FROM ${1:node:22-alpine} AS ${2:build}', 'Base image for a build stage. Pin a version.'],
  ['RUN', 'RUN ${1:command}', 'Execute a command in a new layer.'],
  ['CMD', 'CMD ["${1:executable}", "${2:param}"]', 'Default command (exec form).'],
  ['ENTRYPOINT', 'ENTRYPOINT ["${1:executable}"]', 'Container entrypoint (exec form).'],
  ['COPY', 'COPY ${1:src} ${2:dest}', 'Copy files from the build context or another stage (--from).'],
  ['ADD', 'ADD ${1:src} ${2:dest}', 'Like COPY, plus URLs and archive extraction. Prefer COPY.'],
  ['ENV', 'ENV ${1:KEY}=${2:value}', 'Environment variable (persists in the image: no secrets).'],
  ['ARG', 'ARG ${1:NAME}=${2:default}', 'Build-time variable.'],
  ['EXPOSE', 'EXPOSE ${1:8080}', 'Document a listening port.'],
  ['WORKDIR', 'WORKDIR ${1:/app}', 'Working directory (use absolute paths).'],
  ['USER', 'USER ${1:app}', 'Switch to a non-root user.'],
  ['VOLUME', 'VOLUME ["${1:/data}"]', 'Declare a mount point.'],
  ['LABEL', 'LABEL org.opencontainers.image.${1:source}="${2:https://github.com/org/repo}"', 'Image metadata (OCI labels).'],
  ['HEALTHCHECK', 'HEALTHCHECK --interval=${1:30s} --timeout=${2:3s} --retries=${3:3} \\\n  CMD ${4:curl -f http://localhost:8080/health || exit 1}', 'How to check the container is healthy.'],
  ['SHELL', 'SHELL ["/bin/bash", "-o", "pipefail", "-c"]', 'Change the default shell.'],
  ['STOPSIGNAL', 'STOPSIGNAL ${1:SIGTERM}', 'Signal sent to stop the container.'],
  ['ONBUILD', 'ONBUILD ${1:RUN}', 'Trigger for child images.'],
];

export const DOCKER_IMAGES = ['node:22-alpine', 'node:22-slim', 'python:3.13-slim', 'python:3.13-alpine', 'golang:1.23-alpine', 'gcr.io/distroless/static-debian12:nonroot', 'gcr.io/distroless/base-debian12:nonroot', 'gcr.io/distroless/nodejs22-debian12:nonroot', 'eclipse-temurin:21-jre-alpine', 'eclipse-temurin:21-jdk', 'maven:3.9-eclipse-temurin-21', 'mcr.microsoft.com/dotnet/sdk:8.0', 'mcr.microsoft.com/dotnet/aspnet:8.0-alpine', 'rust:1-slim', 'nginx:1.27-alpine', 'alpine:3.20', 'debian:bookworm-slim', 'ubuntu:24.04', 'busybox:1.37', 'scratch', 'redis:7-alpine', 'postgres:16-alpine'];

const SNIPPETS: { label: string; body: string; doc: string }[] = [
  { label: 'multi-stage: Node.js', body: '# syntax=docker/dockerfile:1\nFROM node:22-alpine AS deps\nWORKDIR /app\nCOPY package.json package-lock.json ./\nRUN --mount=type=cache,target=/root/.npm npm ci\n\nFROM deps AS build\nCOPY . .\nRUN npm run build && npm prune --omit=dev\n\nFROM node:22-alpine AS runtime\nENV NODE_ENV=production\nWORKDIR /app\nCOPY --from=build --chown=node:node /app/dist ./dist\nCOPY --from=build --chown=node:node /app/node_modules ./node_modules\nUSER node\nEXPOSE ${1:3000}\nHEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://localhost:${1:3000}/health || exit 1\nCMD ["node", "dist/server.js"]', doc: 'Cached deps, pruned prod deps, non-root, healthcheck' },
  { label: 'multi-stage: Python', body: '# syntax=docker/dockerfile:1\nFROM python:3.13-slim AS build\nENV PIP_NO_CACHE_DIR=1 PYTHONDONTWRITEBYTECODE=1\nWORKDIR /app\nRUN python -m venv /opt/venv\nENV PATH="/opt/venv/bin:$PATH"\nCOPY requirements.txt .\nRUN pip install -r requirements.txt\n\nFROM python:3.13-slim AS runtime\nENV PATH="/opt/venv/bin:$PATH" PYTHONUNBUFFERED=1\nRUN useradd --system --uid 10001 app\nWORKDIR /app\nCOPY --from=build /opt/venv /opt/venv\nCOPY --chown=app:app . .\nUSER app\nEXPOSE ${1:8000}\nCMD ["gunicorn", "-b", "0.0.0.0:${1:8000}", "${2:app:app}"]', doc: 'Virtualenv copied into a slim runtime, non-root' },
  { label: 'multi-stage: Go (distroless)', body: '# syntax=docker/dockerfile:1\nFROM golang:1.23-alpine AS build\nWORKDIR /src\nCOPY go.mod go.sum ./\nRUN --mount=type=cache,target=/go/pkg/mod go mod download\nCOPY . .\nRUN --mount=type=cache,target=/root/.cache/go-build CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/app ./cmd/${1:app}\n\nFROM gcr.io/distroless/static-debian12:nonroot\nCOPY --from=build /out/app /app\nEXPOSE ${2:8080}\nUSER nonroot:nonroot\nENTRYPOINT ["/app"]', doc: 'Static binary on a distroless non-root image' },
  { label: 'multi-stage: Java (Spring Boot)', body: '# syntax=docker/dockerfile:1\nFROM maven:3.9-eclipse-temurin-21 AS build\nWORKDIR /src\nCOPY pom.xml .\nRUN --mount=type=cache,target=/root/.m2 mvn -q dependency:go-offline\nCOPY src ./src\nRUN --mount=type=cache,target=/root/.m2 mvn -q package -DskipTests\n\nFROM eclipse-temurin:21-jre-alpine AS runtime\nRUN addgroup -S app && adduser -S app -G app\nWORKDIR /app\nCOPY --from=build /src/target/*.jar app.jar\nUSER app\nEXPOSE ${1:8080}\nENTRYPOINT ["java", "-XX:MaxRAMPercentage=75", "-jar", "app.jar"]', doc: '' },
  { label: 'multi-stage: .NET', body: '# syntax=docker/dockerfile:1\nFROM mcr.microsoft.com/dotnet/sdk:8.0 AS build\nWORKDIR /src\nCOPY *.csproj ./\nRUN dotnet restore\nCOPY . .\nRUN dotnet publish -c Release -o /out --no-restore\n\nFROM mcr.microsoft.com/dotnet/aspnet:8.0-alpine AS runtime\nWORKDIR /app\nCOPY --from=build /out .\nUSER $APP_UID\nEXPOSE ${1:8080}\nENTRYPOINT ["dotnet", "${2:App}.dll"]', doc: '' },
  { label: 'non-root user (Debian/Ubuntu)', body: 'RUN groupadd --system --gid 10001 app \\\n && useradd --system --uid 10001 --gid app --no-create-home app\nUSER app', doc: '' },
  { label: 'non-root user (Alpine)', body: 'RUN addgroup -S -g 10001 app && adduser -S -u 10001 -G app app\nUSER app', doc: '' },
  { label: 'apt-get install (best practice)', body: 'RUN apt-get update \\\n && apt-get install -y --no-install-recommends ${1:curl ca-certificates} \\\n && rm -rf /var/lib/apt/lists/*', doc: 'One layer, no recommends, cache cleaned' },
  { label: 'BuildKit secret mount', body: 'RUN --mount=type=secret,id=${1:npmrc},target=/root/.npmrc \\\n    ${2:npm ci}', doc: 'Use a secret at build time without leaving it in a layer' },
  { label: 'HEALTHCHECK (wget)', body: 'HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \\\n  CMD wget -qO- http://localhost:${1:8080}/health || exit 1', doc: '' },
  { label: 'OCI labels', body: 'LABEL org.opencontainers.image.title="${1:app}" \\\n      org.opencontainers.image.source="${2:https://github.com/org/repo}" \\\n      org.opencontainers.image.licenses="${3:MIT}"', doc: '' },
];

export function suggestDockerfile(text: string, line: number, column: number): Suggestion[] {
  const lines = text.split('\n');
  const prefix = (lines[line - 1] ?? '').slice(0, column - 1);
  const out: Suggestion[] = [];

  if (/^\s*[A-Za-z]*$/.test(prefix)) {
    for (const [k, body, doc] of INSTRUCTIONS) out.push({ label: k, insertText: body, snippet: true, kind: 'keyword', documentation: doc, priority: 5 });
    for (const s of SNIPPETS) out.push({ label: s.label, insertText: s.body, snippet: true, kind: 'snippet', documentation: s.doc, priority: 1 });
    return out;
  }
  if (/^\s*FROM\s+(--\S+\s+)*[^\s]*$/i.test(prefix) && !/\sAS\s/i.test(prefix)) {
    const stages = [...text.matchAll(/^\s*FROM\s+.*\s+AS\s+(\S+)/gim)].map((m) => m[1]);
    for (const s of stages) out.push({ label: s, insertText: s, kind: 'reference', detail: 'previous stage', priority: 9 });
    for (const i of DOCKER_IMAGES) out.push({ label: i, insertText: i, kind: 'value', detail: 'image' });
    return out;
  }
  if (/^\s*(COPY|ADD)\s+.*--from=[^\s]*$/i.test(prefix)) {
    const stages = [...text.matchAll(/^\s*FROM\s+.*\s+AS\s+(\S+)/gim)].map((m) => m[1]);
    return stages.map((s) => ({ label: s, insertText: s, kind: 'reference', detail: 'stage' }));
  }
  if (/^\s*(COPY|ADD)\s+(--\S*\s+)*-*[a-z]*$/i.test(prefix)) {
    for (const f of ['--from=', '--chown=', '--chmod=', '--link']) out.push({ label: f, insertText: f, kind: 'keyword' });
    return out;
  }
  if (/^\s*RUN\s+-*[a-z]*$/i.test(prefix)) {
    out.push({ label: '--mount=type=cache', insertText: '--mount=type=cache,target=${1:/root/.cache} \\\n    ', snippet: true, kind: 'keyword', documentation: 'Persistent build cache' });
    out.push({ label: '--mount=type=secret', insertText: '--mount=type=secret,id=${1:name} \\\n    ', snippet: true, kind: 'keyword', documentation: 'Build-time secret, not stored in layers' });
    out.push({ label: '--mount=type=bind', insertText: '--mount=type=bind,source=${1:.},target=${2:/src} \\\n    ', snippet: true, kind: 'keyword' });
    out.push({ label: '--network=none', insertText: '--network=none ', kind: 'keyword' });
    return out;
  }
  if (/^\s*HEALTHCHECK\s+(--\S+\s+)*-*[a-z]*$/i.test(prefix)) {
    for (const f of ['--interval=30s', '--timeout=3s', '--start-period=10s', '--retries=3']) out.push({ label: f, insertText: f + ' ', kind: 'keyword' });
    out.push({ label: 'CMD', insertText: 'CMD ', kind: 'keyword' }, { label: 'NONE', insertText: 'NONE', kind: 'keyword' });
    return out;
  }
  return out;
}

export function hoverDockerfile(text: string, line: number, word: string): string | undefined {
  const l = (text.split('\n')[line - 1] ?? '').trim();
  const first = /^(\w+)/.exec(l)?.[1]?.toUpperCase();
  if (first && first === word.toUpperCase()) {
    const ins = INSTRUCTIONS.find((i) => i[0] === first);
    if (ins) return `**${first}** — ${ins[2]}`;
  }
  return undefined;
}
