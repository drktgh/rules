# CI & Governance Rules

## Reusable Workflows

Repositories consuming `drktgh/rules` should delegate core PR governance to the shared reusable GitHub Actions workflows:

- `drktgh/rules/.github/workflows/reusable-commits.yml@main` — Validates PR titles and commit messages against Conventional Commits.
- `drktgh/rules/.github/workflows/reusable-ast-grep.yml@main` — Runs `ast-grep scan --error` against the repository's `sgconfig.yml`.

## Integrity & Enforcement

1. **Never weaken checks to pass CI**: Do not disable rules globally, relax compiler strictness, delete failing tests, or pass `--no-hooks` / `--no-verify`.
2. **Targeted suppressions only**: If an exceptional case genuinely requires bypassing a rule, use the narrowest possible inline suppression with a clear comment explaining *why* it is safe.
3. **Zero-warning policy**: Treat linter, compiler, `ast-grep`, and formatter failures as build errors in CI.
4. **Local parity**: Run the same checks locally (`ast-grep scan --error`, test suite, typechecker/linter) before pushing via `but push`.
