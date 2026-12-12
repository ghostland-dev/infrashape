import type { GeneratedFile } from '../types';
import { file, slug } from './common';
import type { GenOptions, Language, Recipe } from './common';

const HEALTH_NODE = (p: number) => `HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \\
  CMD node -e "fetch('http://127.0.0.1:${p}/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"`;

export function dockerfileFor(lang: Language, port: number, app: string): string {
  switch (lang) {
    case 'node':
      return `# syntax=docker/dockerfile:1
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci

FROM deps AS build
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:22-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /app/dist ./dist
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/package.json ./package.json
USER node
EXPOSE ${port}
${HEALTH_NODE(port)}
CMD ["node", "dist/server.js"]`;
    case 'python':
      return `# syntax=docker/dockerfile:1
FROM python:3.13-slim AS build
ENV PIP_NO_CACHE_DIR=1 PYTHONDONTWRITEBYTECODE=1
WORKDIR /app
RUN python -m venv /opt/venv
ENV PATH="/opt/venv/bin:$PATH"
COPY requirements.txt ./
RUN pip install -r requirements.txt

FROM python:3.13-slim AS runtime
ENV PATH="/opt/venv/bin:$PATH" PYTHONUNBUFFERED=1
RUN groupadd --system --gid 10001 app \\
 && useradd --system --uid 10001 --gid app --no-create-home app
WORKDIR /app
COPY --from=build /opt/venv /opt/venv
COPY --chown=app:app . .
USER app
EXPOSE ${port}
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \\
  CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:${port}/health').status == 200 else 1)"
CMD ["gunicorn", "--bind", "0.0.0.0:${port}", "app:app"]`;
    case 'go':
      return `# syntax=docker/dockerfile:1
FROM golang:1.23-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN --mount=type=cache,target=/go/pkg/mod go mod download
COPY . .
RUN --mount=type=cache,target=/root/.cache/go-build \\
    CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/${slug(app)} ./...

FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=build /out/${slug(app)} /${slug(app)}
EXPOSE ${port}
USER nonroot:nonroot
ENTRYPOINT ["/${slug(app)}"]`;
    case 'java':
      return `# syntax=docker/dockerfile:1
FROM maven:3.9-eclipse-temurin-21 AS build
WORKDIR /src
COPY pom.xml ./
RUN --mount=type=cache,target=/root/.m2 mvn -q dependency:go-offline
COPY src ./src
RUN --mount=type=cache,target=/root/.m2 mvn -q package -DskipTests

FROM eclipse-temurin:21-jre-alpine AS runtime
RUN addgroup -S -g 10001 app && adduser -S -u 10001 -G app app
WORKDIR /app
COPY --from=build /src/target/*.jar app.jar
USER app
EXPOSE ${port}
HEALTHCHECK --interval=30s --timeout=3s --start-period=30s --retries=3 \\
  CMD wget -qO- http://127.0.0.1:${port}/actuator/health || exit 1
ENTRYPOINT ["java", "-XX:MaxRAMPercentage=75", "-jar", "app.jar"]`;
    case 'dotnet':
      return `# syntax=docker/dockerfile:1
FROM mcr.microsoft.com/dotnet/sdk:8.0 AS build
WORKDIR /src
COPY *.csproj ./
RUN dotnet restore
COPY . .
RUN dotnet publish -c Release -o /out --no-restore

FROM mcr.microsoft.com/dotnet/aspnet:8.0-alpine AS runtime
ENV ASPNETCORE_URLS=http://+:${port}
WORKDIR /app
COPY --from=build /out .
USER $APP_UID
EXPOSE ${port}
ENTRYPOINT ["dotnet", "${app}.dll"]`;
    case 'rust':
      return `# syntax=docker/dockerfile:1
FROM rust:1-slim AS build
WORKDIR /src
COPY Cargo.toml Cargo.lock ./
COPY src ./src
RUN --mount=type=cache,target=/usr/local/cargo/registry --mount=type=cache,target=/src/target \\
    cargo build --release && cp target/release/${slug(app)} /out-app

FROM gcr.io/distroless/cc-debian12:nonroot
COPY --from=build /out-app /app
EXPOSE ${port}
USER nonroot:nonroot
ENTRYPOINT ["/app"]`;
    case 'static':
      return `# syntax=docker/dockerfile:1
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci
COPY . .
RUN npm run build

FROM nginxinc/nginx-unprivileged:1.27-alpine AS runtime
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 8080
USER nginx
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:8080/ || exit 1`;
  }
}

export const DOCKERIGNORE = `.git
.github
.gitlab-ci.yml
node_modules
dist
build
target
__pycache__
*.pyc
.venv
.env
.env.*
!.env.example
*.log
Dockerfile*
docker-compose*.yml
terraform
.terraform
*.tfstate*
*.pem
*.key
secrets
coverage
.DS_Store
`;

export const dockerRecipe: Recipe = {
  id: 'dockerfile',
  title: 'Dockerfile (multi-stage, non-root)',
  group: 'Containers',
  description: 'Reproducible multi-stage build with cache mounts, a non-root user and a healthcheck.',
  options: ['appName', 'language', 'port'],
  generate(o: GenOptions): GeneratedFile[] {
    return [file('Dockerfile', dockerfileFor(o.language, o.language === 'static' ? 8080 : o.port, o.appName)), file('.dockerignore', DOCKERIGNORE)];
  },
};
