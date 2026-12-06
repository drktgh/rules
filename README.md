# drktgh/rules

Unified personal engineering standards repository combining modular AI/human Markdown rules, enforceable `ast-grep` rules with test suites, SHA-pinned reusable GitHub Actions workflows, standardized community/governance files, zero-dependency git hooks, starter tool configs, and a Bun/TypeScript sync & GitHub provisioning CLI.

## Stacks

| Stack | Includes | What it enforces |
| --- | --- | --- |
| `core` | Always included | GitButler (`but`) workflow, Conventional Commits (subject + 72-char wrapped body), CI hardening, GitHub governance |
| `ts` | `core` | Bun-first strict TypeScript, Oxlint + Oxfmt (default) or Biome, no `any` / `!` / `console.log` / `@ts-ignore` / `debugger` |
| `effect` | `core`, `ts` | Effect-TS idioms (`effect.solutions`, `effect.website/llms.txt`, `@effect/language-service`), no `throw` / `try-catch` / `new Promise` / `zod` / `Effect.runPromise` |
| `go` | `core` | Strict Go (`log/slog`, `golangci-lint`, `go test -race`), no `panic` / `fmt.Print*` / `context.TODO()` / `init()` / `os.Exit` |
| `rust` | `core` | Strict Rust (mandatory `tracing`, pedantic clippy), no `.unwrap()` / `.expect()` / `dbg!()` / `todo!()` / `println!()` / `log::*` (auto-fixed to `tracing::*`) |

## Quick Start (Consumer Repositories)

Run all commands below directly inside your target repository via `bunx` (no local clone needed). For AI agents onboarding a repository, see [llms.txt](llms.txt).

### 1. Day 1: Onboard a Repository

```sh
# Auto-detect stacks (package.json/effect, go.mod, Cargo.toml) and prompt interactively for options
bunx github:drktgh/rules init

# Non-interactive defaults for AI agents or CI scripts
bunx github:drktgh/rules init --yes

# Override stacks, choose Biome + all 5 agent adapters, and copy starter configs
bunx github:drktgh/rules init --stacks ts,effect --ts-linter biome --agents all --templates --yes

# Verify local hooks, tools, and file sync parity
bunx github:drktgh/rules doctor
```

### 2. Provision GitHub Governance

```sh
# Apply repo settings, security alerts, standard labels, and branch/tag rulesets via gh
bunx github:drktgh/rules github apply --repo owner/my-app

# Audit both local repository health and live GitHub settings
bunx github:drktgh/rules doctor --github --repo owner/my-app
```

### 3. Day 2: Update & Check Drift

```sh
# Re-sync managed files using .rules.json
bunx github:drktgh/rules sync

# Check for local modifications against upstream drktgh/rules
bunx github:drktgh/rules status

# Run deterministic PR quality & slop heuristics locally against origin/main
bunx github:drktgh/rules slop check --base origin/main --markdown
```

### 4. CI-Only Mode (Pick & Choose)

If you only want GitHub Actions enforcement without syncing local `.rules/`, `.githooks/`, or agent adapters, call any reusable workflow directly from `.github/workflows/ci.yml`:

```yaml
jobs:
  commits:
    uses: drktgh/rules/.github/workflows/reusable-commits.yml@main
  ast-grep:
    uses: drktgh/rules/.github/workflows/reusable-ast-grep.yml@main
```

### 5. Managed vs. Editable Files

- **Managed (overwritten on `sync`, tracked in `.rules.json`)**:
  - `.rules/<stack>/*.md` and the `<!-- drktgh/rules:start -->` ... `<!-- drktgh/rules:end -->` block in `AGENTS.md`
  - `.ast-grep/rules/<stack>/*.yml` and `sgconfig.yml`
  - `.githooks/commit-msg` (Conventional Commits subject + blank line + 72-char wrapped body) and `.githooks/pre-commit` (staged-diff secret scan + `ast-grep scan --error`; annotate intentional test fixtures with `rules:allow-secret`)
  - **Cross-agent enforcement (`--agents antigravity,claude,codex,opencode,pi`)**: shared guard engine (`.rules/hooks/policy.ts`, `.rules/hooks/guard.ts`), thin adapters (`.agents/hooks.json`, `.claude/settings.json`, `CLAUDE.md`, `AGENTS.md`, `.opencode/plugins/drktgh-rules.ts`, `.pi/extensions/drktgh-rules.ts`), and progressive-disclosure skills under `.agents/skills/` (`gitbutler`, `commit-craft`, `github-governance`, plus `effect-ts`, `go-standards`, `rust-standards`)
  - Standardized community files: `CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, `.github/PULL_REQUEST_TEMPLATE.md`, `.github/ISSUE_TEMPLATE/{bug_report,feature_request,task,config}.yml`, `.github/CODEOWNERS`, `.github/release.yml`, `.github/SUPPORT.md`, and stack-aware `.github/dependabot.yml`
  - `.github/workflows/rules-governance.yml` and `.github/workflows/release.yml`
- **Yours to edit (preserved across `sync`)**:
  - `.github/workflows/ci.yml` starter workflow wired to your stack's reusable language checks
  - Custom project notes in `AGENTS.md` outside the managed `drktgh/rules` markers
  - Starter configs copied with `--templates` (`README.md`, `CHANGELOG.md`, `release-please`, `.oxlintrc.json`/`.oxfmtrc.json` or `biome.json`, `.golangci.yml`, `clippy.toml`) unless `--force` is passed

## Reusable GitHub Actions Workflows

Any repository can call the shared SHA-pinned governance, release, and language CI workflows directly:

- `drktgh/rules/.github/workflows/reusable-commits.yml@main` — Conventional Commits subject, body & `Assisted-by:` check
- `drktgh/rules/.github/workflows/reusable-ast-grep.yml@main` — `ast-grep scan --error`
- `drktgh/rules/.github/workflows/reusable-ts.yml@main` — Bun install, Oxlint+Oxfmt or Biome, `tsc --noEmit`, and tests
- `drktgh/rules/.github/workflows/reusable-go.yml@main` — `gofmt`, `go vet`, `golangci-lint`, and `go test -race`
- `drktgh/rules/.github/workflows/reusable-rust.yml@main` — `rustfmt`, `cargo clippy -D warnings`, and tests with `rust-cache`
- `drktgh/rules/.github/workflows/reusable-dependency-review.yml@main` — PR dependency vulnerability gate
- `drktgh/rules/.github/workflows/reusable-slop-check.yml@main` — Role-tiered PR slop heuristics (`needs-triage`, `slop-review`, `slop-override`)
- `drktgh/rules/.github/workflows/reusable-pr-labeler.yml@main` — Automatic Conventional Commit, path, and `stack` PR labeling plus default author assignment
- `drktgh/rules/.github/workflows/reusable-stack-guard.yml@main` — Bottom-up merge guard for stacked PRs
- `drktgh/rules/.github/workflows/reusable-release-please.yml@main` — Automated SemVer Release PRs, `CHANGELOG.md`, `vX.Y.Z` tags, and GitHub Releases
- `drktgh/rules/.github/workflows/reusable-attest.yml@main` — SLSA build provenance attestations (`actions/attest-build-provenance`)

## Developing `drktgh/rules` Locally

Run these commands inside a local clone of `drktgh/rules`:

```sh
# List stacks or run the CLI from your local checkout
bun run rules list
bun run rules init --target ../my-app

# Run all tests (unit + E2E consumer matrix + dogfood parity + docs-as-tests)
bun test

# Or run targeted suites
bun run test:unit
bun run test:e2e
bun run test:integrity

# Refresh dogfooded copies (.rules/hooks, .agents/*, community files)
bun run dogfood:sync

# Run all 21 ast-grep rule test suites
bun run ast:test

# Scan TypeScript sources with ast-grep rules
bun run ast:scan

# Run simulated (or opt-in --mode live) adversarial guardrail evaluations
bun run eval:agents

# Enable local git hooks in this repo
git config core.hooksPath .githooks
```

## Contributing & Security

- [CONTRIBUTING.md](CONTRIBUTING.md)
- [SECURITY.md](SECURITY.md)
- [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)
- [CHANGELOG.md](CHANGELOG.md)

## License

[MIT](LICENSE)
