# Contributing

1. `npm install`, then `npm run dev` and `npm test`.
2. Keep `src/core` free of DOM and React imports.
3. New lint rule: add it to the relevant parser with a stable ID (e.g. `K8S0xx`), add a flaw to `examples/` if useful and a test in `tests/analyze.test.ts`.
4. New generator: add a recipe in `src/core/generators/`; `tests/generators.test.ts` lints its output with InfraShape itself, so generated files must stay clean.
5. `npm run build` must pass (strict TypeScript, no unused symbols) before opening a PR. GitHub Actions runs the tests and the build on every pull request, then publishes `main` to GitHub Pages.
6. A pull request lets Ismail Mouyahada include the contribution in InfraShape under the repository license. It does not grant a right to copy or sell the project.

Ideas: more cloud resources in `TF_RESOURCES`, Pulumi/CDK, Bicep, ArgoCD/Flux, Kustomize overlays, a VS Code extension and a CLI wrapping `src/core`.
