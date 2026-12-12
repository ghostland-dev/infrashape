# InfraShape

**See your infrastructure as code, live in the browser.**

InfraShape draws the architecture behind Docker, Kubernetes, Helm, Terraform, Ansible, CI, Jenkins, Argo CD, and SQL. The diagram updates as you type. A linter flags risky defaults. Generators write a starter project. Nothing is uploaded: parsing stays on your machine.

**[Open the live demo](https://ghostland-dev.github.io/infrashape/)**

[![CI](https://github.com/ghostland-dev/infrashape/actions/workflows/ci.yml/badge.svg)](https://github.com/ghostland-dev/infrashape/actions/workflows/ci.yml)

Author: **Ismail Mouyahada**, software engineer and DevSecOps.

## Demo accounts

The demo asks you to sign in. These accounts are public and only unlock the page:

| Account | Email | Password |
| --- | --- | --- |
| Admin | `admin@infrashape.dev` | `admin-demo` |
| Viewer | `viewer@infrashape.dev` | `viewer-demo` |

Click a card on the sign-in screen, or type the pair yourself.

## What you can do

- **Diagrams** for Dockerfile stages, Compose services, Kubernetes, Helm, Terraform (AWS, Azure, GCP), Ansible, GitHub Actions, GitLab CI, Jenkins, Argo CD, and SQL.
- **Workspaces, projects, and environments.** One workspace holds several projects. Each project has `dev`, `stage`, and `prod`, with its own files.
- **Databases and secrets** called out from Compose, Kubernetes, and Terraform.
- **Live diff.** Nodes flash when they change. New, edited, and removed badges compare against a baseline you can reset.
- **Network view** for VPCs, subnets, gateways, security groups, services, and ingress.
- **Editor** with Monaco completion, hover docs, and inline diagnostics.
- **Linter** with stable rule IDs (`DF`, `DC`, `K8S`, `HLM`, `TF`, `ANS`, `GH`, `GL`, `JK`, `ARGO`, `SQL`).
- **Generators** for Dockerfile, Compose, Kubernetes, Helm, Terraform, Ansible, GitHub Actions, GitLab CI, and a DevSecOps baseline. The test suite lints what the generators write.
- **Export** to Mermaid, D2, Markdown, SARIF, and a ZIP of the workspace.
- **Local model assist** for explain and fix, through an OpenAI-compatible endpoint on localhost or a small model in the browser.
- **Rank.** Each environment has a health score, a level, and badges. Fixing errors raises the rank.
- **Landing and galaxy.** The home page introduces the studio. Twelve DevSecOps stars light up from the files in the current environment.

Click a node to jump to its code. Move the cursor to highlight its node.

## Quick start

```bash
npm install
npm run dev        # http://localhost:5173
npm test
npm run build      # static site in dist/
docker build -t infrashape . && docker run -p 8080:80 infrashape
```

Open a folder, or load the demo project. The demo files contain deliberate flaws so the linter has something to show.

## How it is built

```
src/core      pure TypeScript, no DOM
  parsers/    one module per technology → Graph + Diagnostic[]
  completion/ schema DSL and suggestion engines
  generators/ recipes → GeneratedFile[]
src/ui        React, Monaco, React Flow
examples/     demo workspace
tests/        vitest
```

A new technology is a parser, a detector rule, and a test. `src/core` can be reused by a CLI or an editor extension.

## Limits

Static analysis only. There is no `terraform plan`, no rendered Helm chart, and no live cluster. The linter is a practical subset. Keep Trivy, Checkov, kube-linter, hadolint, or ansible-lint in CI.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) and the [code of conduct](CODE_OF_CONDUCT.md). Version française : [README.fr.md](README.fr.md).

## License

You may use the published application for your own projects. Copying, cloning, or selling InfraShape without written permission from Ismail Mouyahada is prohibited. See [LICENSE](LICENSE).

The first public commits were published under MIT. That grant stays for copies already received under MIT. Later versions use the license in this repository.
