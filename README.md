# drktgh/rules

Unified personal engineering standards repository combining modular AI/human Markdown rules, enforceable `ast-grep` rules with test suites, reusable GitHub Actions workflows, zero-dependency git hooks, starter tool configs, and a Bun/TypeScript sync CLI.

## Stacks

| Stack | Includes | What it enforces |
| --- | --- | --- |
| `core` | Always included | GitButler (`but`) workflow, Conventional Commits, CI integrity |
| `ts` | `core` | Bun-first strict TypeScript, Biome config, no `any` / `!` / `console.log` |
| `effect` | `core`, `ts` | Effect-TS idioms (`effect.solutions`, `effect.website/llms.txt`, `@effect/language-service`), no `throw` / `try-catch` / `new Promise` |
| `go` | `core` | Strict Go (`log/slog`, `golangci-lint`, `go test -race`), no `panic` / `fmt.Print*` / `context.TODO()` |
| `rust` | `core` | Strict Rust (mandatory `tracing`, pedantic clippy), no `.unwrap()` / `dbg!()` / `todo!()` / `println!()` / `log::*` |

## Quick Start: Sync into a Target Repository

```sh
# List available stacks
bun run rules list

# Initialize rules, ast-grep rules, hooks, and CI workflow in a target repo
bun run rules init --stacks ts,effect --target ../my-app

# Optionally include stack starter configs (biome.json, tsconfig.json, .golangci.yml, clippy.toml)
bun run rules init --stacks go,rust --templates --target ../my-service

# Check for drift against drktgh/rules
bun run rules status --target ../my-app

# Re-sync using the target repo's .rules.json manifest
bun run rules sync --target ../my-app
```

Synced repositories receive:

- `.rules/<stack>/*.md` and a managed `<!-- drktgh/rules:start -->` block in `AGENTS.md` (preserving your custom notes outside the markers)
- `.ast-grep/rules/<stack>/*.yml` and `sgconfig.yml`
- `.githooks/commit-msg` (Conventional Commits) and `.githooks/pre-commit` (`ast-grep scan --error`)
- `.github/workflows/rules-governance.yml`
- `.rules.json` manifest

## Reusable GitHub Actions Workflows

Any repository can call the shared governance workflows directly:

```yaml
name: Rules Governance

on:
  pull_request:
  push:
    branches: [main]

jobs:
  commits:
    uses: drktgh/rules/.github/workflows/reusable-commits.yml@main

  ast-grep:
    uses: drktgh/rules/.github/workflows/reusable-ast-grep.yml@main
```

## Local Development & Verification

```sh
# Run CLI unit tests
bun test

# Run all 14 ast-grep rule test suites
bun run ast:test

# Scan cli/ with TypeScript ast-grep rules
bun run ast:scan

# Enable local git hooks in this repo
git config core.hooksPath .githooks
```

## License

[MIT](LICENSE)
