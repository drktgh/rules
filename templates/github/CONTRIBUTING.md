# Contributing

Thank you for contributing! This repository follows the engineering standards defined by `drktgh/rules`.

## Workflow

1. **GitButler (`but`)**: Use `but branch new <type>/<slug>`, `but commit -m "..."`, `but push`, and `but pr new` for changes. Never bypass hooks with `--no-hooks` or `--no-verify`.
2. **Branch naming**: Use `<type>/<short-slug>` in lowercase kebab-case (for example `feat/sync-status` or `fix/commit-wrap`).
3. **Commit messages**:
   - Follow Conventional Commits (`<type>(<scope>): <imperative subject>`, <= 72 chars, no trailing period).
   - Separate subject and body with a blank line, wrap body lines at 72 chars, and explain *why* for non-trivial `feat`/`fix`/`refactor`/`perf` commits.
4. **Pull requests**:
   - Keep PRs focused and link issues using `Closes #<number>` or `Refs #<number>`.
   - Ensure all CI checks (`ast-grep`, tests, commit validation, dependency review) pass before merging.

## Local Checks

Run tests and static checks locally before pushing:

```sh
ast-grep scan --error
```

See `README.md` or `AGENTS.md` for language-specific test commands.
