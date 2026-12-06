# Agent Instructions (`drktgh/rules`)

This repository defines and dogfoods the engineering standards for `drktgh`.

## Mandatory Rules

Read and follow these rules before making any change or running VCS commands:

- [GitButler Workflow](rules/core/git-butler.md) — Use `but` (`status`, `diff`, `commit`, `branch`, `push`, `pull`, `pr`, `merge`) for all mutations; name branches `<type>/<slug>`; never use raw `git` write commands or `--no-hooks`.
- [GitButler CLI Skill](rules/core/git-butler-skill/SKILL.md) — Complete `but` CLI command, ID, and workflow reference.
- [Commit Messages](rules/core/commits.md) — Follow Conventional Commits (`type(scope): subject`, <= 72 chars, no trailing period, blank line before body, 72-char wrapped body explaining *why*).
- [CI & Governance](rules/core/ci.md) — SHA-pinned actions, least-privilege permissions, 7-day artifact retention, never weaken checks or bypass hooks.
- [GitHub Governance](rules/core/github.md) — Standardized community Markdown/`.github/` files, squash-only PRs, `protect-main` & `protect-semver-tags` rulesets, `release-please` releases, and `rules github apply`.
- [TypeScript Rules](rules/typescript/rules.md) — Applies to `cli/`: Bun-first, strict types, no `any`, no `!`, no `console.log`.

## Verification Commands

Run all checks before committing:

```sh
bun test
bun run ast:test
bun run ast:scan
```
