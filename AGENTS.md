# Agent Instructions (`drktgh/rules`)

This repository defines and dogfoods the engineering standards for `drktgh`.

## Mandatory Rules

Read and follow these rules before making any change or running VCS commands:

- [GitButler Workflow](rules/core/git-butler.md) — Use `but` (`status`, `diff`, `commit`, `branch`, `push`, `pull`, `pr`) for all mutations; never use raw `git` write commands or `--no-hooks`.
- [Commit Messages](rules/core/commits.md) — Follow Conventional Commits (`type(scope): subject`, <= 72 chars, no trailing period).
- [CI & Governance](rules/core/ci.md) — Never weaken checks or bypass hooks.
- [TypeScript Rules](rules/typescript/rules.md) — Applies to `cli/`: Bun-first, strict types, no `any`, no `!`, no `console.log`.

## Verification Commands

Run all checks before committing:

```sh
bun test
bun run ast:test
bun run ast:scan
```
