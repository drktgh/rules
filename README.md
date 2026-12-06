# drktgh/rules

Unified personal engineering standards repository combining modular AI/human Markdown rules, enforceable `ast-grep` rules with test suites, SHA-pinned reusable GitHub Actions workflows, standardized community/governance files, zero-dependency git hooks, starter tool configs, and a Bun/TypeScript sync & GitHub provisioning CLI.

## Stacks

| Stack | Includes | What it enforces |
| --- | --- | --- |
| `core` | Always included | GitButler (`but`) workflow, Conventional Commits (subject + 72-char wrapped body), CI hardening, GitHub governance |
| `ts` | `core` | Bun-first strict TypeScript, Oxlint + Oxfmt (default) or Biome, no `any` / `!` / `console.log` |
| `effect` | `core`, `ts` | Effect-TS idioms (`effect.solutions`, `effect.website/llms.txt`, `@effect/language-service`), no `throw` / `try-catch` / `new Promise` |
| `go` | `core` | Strict Go (`log/slog`, `golangci-lint`, `go test -race`), no `panic` / `fmt.Print*` / `context.TODO()` |
| `rust` | `core` | Strict Rust (mandatory `tracing`, pedantic clippy), no `.unwrap()` / `dbg!()` / `todo!()` / `println!()` / `log::*` |

## Quick Start: Sync into a Target Repository

```sh
# List available stacks
bun run rules list

# Initialize rules, ast-grep rules, hooks, agent adapters, GitHub files, and CI workflows
# (prompts interactively for Oxlint+Oxfmt vs. Biome and agent adapters when run in a TTY)
bun run rules init --stacks ts,effect --target ../my-app

# Non-interactive with explicit TypeScript linter and all 5 agent adapters
bun run rules init --stacks ts,effect --ts-linter oxlint --agents all --templates --yes --target ../my-app

# Include non-overwriting starter configs (README.md, CHANGELOG.md, release-please, .oxlintrc.json/.oxfmtrc.json or biome.json, etc.)
bun run rules init --stacks go,rust --templates --target ../my-service

# Provision GitHub repo settings, security flags, standard labels, and branch/tag rulesets via gh
bun run rules github apply --repo owner/my-app

# Run deterministic PR quality & slop checks locally against origin/main
bun run rules slop check --base origin/main --markdown

# Check for drift against drktgh/rules
bun run rules status --target ../my-app

# Re-sync using the target repo's .rules.json manifest
bun run rules sync --target ../my-app
```

Synced repositories receive:

- `.rules/<stack>/*.md` and a managed `<!-- drktgh/rules:start -->` block in `AGENTS.md` (preserving your custom notes outside the markers)
- `.ast-grep/rules/<stack>/*.yml` and `sgconfig.yml`
- `.githooks/commit-msg` (Conventional Commits subject + blank line + 72-char wrapped body) and `.githooks/pre-commit` (`ast-grep scan --error`)
- **Cross-agent enforcement (`--agents antigravity,claude,codex,opencode,pi`)**:
  - Shared zero-dep guard engine (`.rules/hooks/policy.ts`, `.rules/hooks/guard.ts`): hard-deny `PreToolUse` (raw `git` writes, `--no-hooks`, bad `but` branch/commit syntax, `.env`/private keys, catastrophic shell commands), single-file `ast-grep` `PostToolUse`, loop-safe `Stop`, and `SessionStart` context injection
  - Thin adapters: `.agents/hooks.json` (Antigravity), `.claude/settings.json` + `CLAUDE.md` (Claude Code), `AGENTS.md` (Codex), `.opencode/plugins/drktgh-rules.ts` (OpenCode), `.pi/extensions/drktgh-rules.ts` (Pi)
  - Stack-aware progressive-disclosure skills under `.agents/skills/` (`gitbutler`, `commit-craft`, `github-governance`, plus `effect-ts`, `go-standards`, `rust-standards`)
- Standardized community files: `CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, `.github/PULL_REQUEST_TEMPLATE.md`, `.github/ISSUE_TEMPLATE/{bug_report,feature_request,config}.yml`, `.github/CODEOWNERS`, `.github/release.yml`, `.github/SUPPORT.md`, and stack-aware `.github/dependabot.yml`
- `.github/workflows/rules-governance.yml` and `.github/workflows/release.yml`
- `.rules.json` manifest

## Reusable GitHub Actions Workflows

Any repository can call the shared SHA-pinned governance and release workflows directly:

- `drktgh/rules/.github/workflows/reusable-commits.yml@main` — Conventional Commits subject, body & `Assisted-by:` check
- `drktgh/rules/.github/workflows/reusable-ast-grep.yml@main` — `ast-grep scan --error`
- `drktgh/rules/.github/workflows/reusable-dependency-review.yml@main` — PR dependency vulnerability gate
- `drktgh/rules/.github/workflows/reusable-slop-check.yml@main` — Role-tiered PR slop heuristics (`needs-triage`, `slop-review`, `slop-override`)
- `drktgh/rules/.github/workflows/reusable-release-please.yml@main` — Automated SemVer Release PRs, `CHANGELOG.md`, `vX.Y.Z` tags, and GitHub Releases
- `drktgh/rules/.github/workflows/reusable-attest.yml@main` — SLSA build provenance attestations (`actions/attest-build-provenance`)

## Local Development & Verification

```sh
# Run all tests (unit + E2E consumer matrix + dogfood parity + docs-as-tests)
bun test

# Or run targeted suites
bun run test:unit
bun run test:e2e
bun run test:integrity

# Refresh dogfooded copies (.rules/hooks, .agents/*, community files)
bun run dogfood:sync

# Run all 14 ast-grep rule test suites
bun run ast:test

# Scan TypeScript sources with ast-grep rules
bun run ast:scan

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
