import type { Language } from './common';
import { file, image, slug } from './common';
import type { GenOptions, Recipe } from './common';

interface Lang { setup: string; test: string; sast: string; cache?: string }

const GH_LANG: Record<Language, Lang> = {
  node: { setup: `      - uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: npm`, test: `      - run: npm ci
      - run: npm run lint --if-present
      - run: npm test --if-present
      - run: npm audit --audit-level=high`, sast: 'javascript-typescript' },
  python: { setup: `      - uses: actions/setup-python@v5
        with:
          python-version: "3.13"
          cache: pip`, test: `      - run: pip install -r requirements.txt pytest pip-audit
      - run: pytest
      - run: pip-audit -r requirements.txt`, sast: 'python' },
  go: { setup: `      - uses: actions/setup-go@v5
        with:
          go-version: "1.23"`, test: `      - run: go vet ./...
      - run: go test -race ./...`, sast: 'go' },
  java: { setup: `      - uses: actions/setup-java@v4
        with:
          distribution: temurin
          java-version: 21
          cache: maven`, test: `      - run: mvn -B verify`, sast: 'java-kotlin' },
  dotnet: { setup: `      - uses: actions/setup-dotnet@v4
        with:
          dotnet-version: 8.0.x`, test: `      - run: dotnet restore
      - run: dotnet test --no-restore`, sast: 'csharp' },
  rust: { setup: `      - uses: dtolnay/rust-toolchain@stable`, test: `      - run: cargo test --locked
      - run: cargo clippy -- -D warnings`, sast: 'rust' },
  static: { setup: `      - uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: npm`, test: `      - run: npm ci
      - run: npm run build`, sast: 'javascript-typescript' },
};

export const githubRecipe: Recipe = {
  id: 'github-actions',
  title: 'GitHub Actions DevSecOps pipeline',
  group: 'CI/CD',
  description: 'Test → secret scan, SAST, SCA and IaC scan → signed image with SBOM and provenance → deploy. Least-privilege tokens, concurrency, timeouts.',
  options: ['appName', 'language', 'registry', 'deploy', 'sign', 'namespace'],
  generate(o: GenOptions) {
    const n = slug(o.appName);
    const L = GH_LANG[o.language];
    const img = image(o);
    const host = o.registry.split('/')[0];
    const ghcr = host === 'ghcr.io';
    const files = [
      file('.github/workflows/ci.yml', `name: CI

on:
  push:
    branches: [main]
  pull_request:

permissions:
  contents: read

concurrency:
  group: ci-\${{ github.workflow }}-\${{ github.ref }}
  cancel-in-progress: true

jobs:
  test:
    runs-on: ubuntu-latest
    timeout-minutes: 15
    steps:
      - uses: actions/checkout@v4
        with:
          persist-credentials: false
${L.setup}
${L.test}

  security:
    runs-on: ubuntu-latest
    timeout-minutes: 20
    permissions:
      contents: read
      security-events: write
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
          persist-credentials: false

      - name: Secret scan (gitleaks)
        uses: gitleaks/gitleaks-action@v2
        env:
          GITHUB_TOKEN: \${{ secrets.GITHUB_TOKEN }}

      - name: Dependency, secret and IaC scan (Trivy)
        uses: aquasecurity/trivy-action@0.28.0
        with:
          scan-type: fs
          scan-ref: .
          scanners: vuln,secret,misconfig
          severity: HIGH,CRITICAL
          ignore-unfixed: true
          exit-code: "1"

      - name: Initialise CodeQL (SAST)
        uses: github/codeql-action/init@v3
        with:
          languages: ${L.sast}
      - name: Analyse
        uses: github/codeql-action/analyze@v3

  dependency-review:
    if: github.event_name == 'pull_request'
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - uses: actions/checkout@v4
        with:
          persist-credentials: false
      - uses: actions/dependency-review-action@v4
        with:
          fail-on-severity: high

  image:
    needs: [test, security]
    runs-on: ubuntu-latest
    timeout-minutes: 30
    permissions:
      contents: read
      packages: write
      id-token: write
      security-events: write
    outputs:
      digest: \${{ steps.push.outputs.digest }}
    steps:
      - uses: actions/checkout@v4
        with:
          persist-credentials: false
      - uses: docker/setup-buildx-action@v3
      - name: Log in to the registry
        if: github.event_name != 'pull_request'
        uses: docker/login-action@v3
        with:
          registry: ${host}
          username: \${{ ${ghcr ? 'github.actor' : 'secrets.REGISTRY_USER'} }}
          password: \${{ ${ghcr ? 'secrets.GITHUB_TOKEN' : 'secrets.REGISTRY_PASSWORD'} }}
      - id: meta
        uses: docker/metadata-action@v5
        with:
          images: ${img}
          tags: |
            type=sha,format=long
            type=ref,event=tag
            type=raw,value=latest,enable={{is_default_branch}}
      - id: push
        uses: docker/build-push-action@v6
        with:
          context: .
          push: \${{ github.event_name != 'pull_request' }}
          load: \${{ github.event_name == 'pull_request' }}
          tags: \${{ steps.meta.outputs.tags }}
          labels: \${{ steps.meta.outputs.labels }}
          provenance: true
          sbom: true
          cache-from: type=gha
          cache-to: type=gha,mode=max
      - name: Scan the image (Trivy)
        uses: aquasecurity/trivy-action@0.28.0
        with:
          image-ref: ${img}:sha-\${{ github.sha }}
          severity: HIGH,CRITICAL
          ignore-unfixed: true
          exit-code: "1"
        if: github.event_name != 'pull_request'
${o.sign ? `      - uses: sigstore/cosign-installer@v3
        if: github.event_name != 'pull_request'
      - name: Sign the image (keyless)
        if: github.event_name != 'pull_request'
        run: cosign sign --yes ${img}@\${{ steps.push.outputs.digest }}
` : ''}`),
    ];
    if (o.deploy !== 'none') {
      const step = o.deploy === 'helm'
        ? `      - uses: azure/setup-helm@v4
      - name: Deploy with Helm
        run: |
          helm upgrade --install ${n} charts/${n} \\
            --namespace ${slug(o.namespace)} --create-namespace \\
            --set image.tag=sha-\${{ github.sha }} \\
            --atomic --timeout 5m`
        : `      - uses: azure/setup-kubectl@v4
      - name: Deploy with kubectl
        run: |
          kubectl apply -k k8s/
          kubectl -n ${slug(o.namespace)} set image deployment/${n} ${n}=${img}:sha-\${{ github.sha }}
          kubectl -n ${slug(o.namespace)} rollout status deployment/${n} --timeout=5m`;
      files.push(file('.github/workflows/deploy.yml', `name: Deploy

on:
  workflow_run:
    workflows: [CI]
    branches: [main]
    types: [completed]

permissions:
  contents: read

concurrency:
  group: deploy-production
  cancel-in-progress: false

jobs:
  deploy:
    if: \${{ github.event.workflow_run.conclusion == 'success' }}
    runs-on: ubuntu-latest
    timeout-minutes: 15
    environment: production
    steps:
      - uses: actions/checkout@v4
        with:
          persist-credentials: false
      # Authenticate to your cluster with OIDC (no long-lived keys), e.g. AWS:
      # - uses: aws-actions/configure-aws-credentials@v4
      #   with:
      #     role-to-assume: arn:aws:iam::123456789012:role/github-deploy
      #     aws-region: ${o.region}
${step}`));
    }
    files.push(
      file('.github/dependabot.yml', `version: 2
updates:
  - package-ecosystem: github-actions
    directory: /
    schedule:
      interval: weekly
  - package-ecosystem: docker
    directory: /
    schedule:
      interval: weekly
  - package-ecosystem: ${o.language === 'node' || o.language === 'static' ? 'npm' : o.language === 'python' ? 'pip' : o.language === 'go' ? 'gomod' : o.language === 'java' ? 'maven' : o.language === 'dotnet' ? 'nuget' : 'cargo'}
    directory: /
    schedule:
      interval: weekly
  - package-ecosystem: terraform
    directory: /terraform
    schedule:
      interval: weekly`),
      file('.github/CODEOWNERS', `# Review required from the platform team for infrastructure changes.\n/terraform/      @${slug(o.appName)}-platform\n/k8s/            @${slug(o.appName)}-platform\n/charts/         @${slug(o.appName)}-platform\n/.github/        @${slug(o.appName)}-platform\n`),
    );
    return files;
  },
};

export const gitlabRecipe: Recipe = {
  id: 'gitlab-ci',
  title: 'GitLab CI DevSecOps pipeline',
  group: 'CI/CD',
  description: 'build → test → scan (SAST, secrets, dependencies, container) → deploy, using GitLab security templates and a Trivy image scan.',
  options: ['appName', 'language', 'deploy', 'namespace'],
  generate(o: GenOptions) {
    const n = slug(o.appName);
    const testImage: Record<Language, { image: string; script: string[] }> = {
      node: { image: 'node:22-alpine', script: ['npm ci', 'npm test --if-present'] },
      python: { image: 'python:3.13-slim', script: ['pip install -r requirements.txt pytest', 'pytest'] },
      go: { image: 'golang:1.23-alpine', script: ['go vet ./...', 'go test ./...'] },
      java: { image: 'maven:3.9-eclipse-temurin-21', script: ['mvn -B verify'] },
      dotnet: { image: 'mcr.microsoft.com/dotnet/sdk:8.0', script: ['dotnet restore', 'dotnet test'] },
      rust: { image: 'rust:1-slim', script: ['cargo test --locked'] },
      static: { image: 'node:22-alpine', script: ['npm ci', 'npm run build'] },
    };
    const t = testImage[o.language];
    const deploy = o.deploy === 'helm'
      ? [`    - helm upgrade --install ${n} charts/${n} --namespace ${slug(o.namespace)} --create-namespace --set image.tag=$CI_COMMIT_SHORT_SHA --atomic --timeout 5m`]
      : [`    - kubectl apply -k k8s/`, `    - kubectl -n ${slug(o.namespace)} set image deployment/${n} ${n}=$CI_REGISTRY_IMAGE:$CI_COMMIT_SHORT_SHA`, `    - kubectl -n ${slug(o.namespace)} rollout status deployment/${n} --timeout=5m`];
    return [
      file('.gitlab-ci.yml', `stages: [build, test, scan, deploy]

workflow:
  rules:
    - if: $CI_PIPELINE_SOURCE == "merge_request_event"
    - if: $CI_COMMIT_BRANCH == $CI_DEFAULT_BRANCH

default:
  interruptible: true
  retry:
    max: 1
    when: runner_system_failure

include:
  - template: Security/SAST.gitlab-ci.yml
  - template: Security/Secret-Detection.gitlab-ci.yml
  - template: Security/Dependency-Scanning.gitlab-ci.yml
  - template: Jobs/SAST-IaC.gitlab-ci.yml

variables:
  IMAGE: $CI_REGISTRY_IMAGE:$CI_COMMIT_SHORT_SHA

build-image:
  stage: build
  image: docker:27
  services:
    - docker:27-dind
  script:
    - echo "$CI_REGISTRY_PASSWORD" | docker login -u "$CI_REGISTRY_USER" --password-stdin "$CI_REGISTRY"
    - docker build --pull -t "$IMAGE" .
    - docker push "$IMAGE"

unit-tests:
  stage: test
  image: ${t.image}
  script:
${t.script.map((s) => `    - ${s}`).join('\n')}

container-scan:
  stage: scan
  image:
    name: aquasec/trivy:0.56.2
    entrypoint: [""]
  needs: [build-image]
  variables:
    TRIVY_USERNAME: $CI_REGISTRY_USER
    TRIVY_PASSWORD: $CI_REGISTRY_PASSWORD
  script:
    - trivy image --exit-code 1 --severity HIGH,CRITICAL --ignore-unfixed "$IMAGE"

deploy-production:
  stage: deploy
  image: ${o.deploy === 'helm' ? 'alpine/helm:3.16.2' : 'bitnami/kubectl:1.31'}
  needs: [unit-tests, container-scan]
  environment:
    name: production
  resource_group: production
  interruptible: false
  rules:
    - if: $CI_COMMIT_BRANCH == $CI_DEFAULT_BRANCH
      when: manual
  script:
${deploy.join('\n')}`),
    ];
  },
};
