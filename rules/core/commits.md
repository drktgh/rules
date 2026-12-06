# Commit Message Rules

All commits and pull request titles MUST follow [Conventional Commits 1.0.0](https://www.conventionalcommits.org/).

## Format

```text
<type>(<optional-scope>): <imperative subject>

[optional body]

[optional footer(s)]
```

## Rules

1. **Allowed `<type>` values**:
   - `feat`: A new feature
   - `fix`: A bug fix
   - `docs`: Documentation only changes
   - `style`: Formatting or whitespace changes with no semantic impact
   - `refactor`: Code change that neither fixes a bug nor adds a feature
   - `perf`: Performance improvement
   - `test`: Adding or updating tests
   - `build`: Build system or dependency changes
   - `ci`: CI configuration and workflow changes
   - `chore`: Maintenance tasks that do not modify `src` or `test`
   - `revert`: Reverts a previous commit
2. **Scope**: Lowercase identifier matching `[a-z0-9._/-]+` (e.g., `cli`, `effect-ts`, `rust/tracing`).
3. **Subject**:
   - Imperative mood ("add", "fix", "enforce", not "added" or "fixes").
   - Maximum 72 characters for the entire first line (`type(scope): subject`).
   - Do not end with a trailing period (`.`).
4. **Breaking changes**: Append `!` before `:` (e.g., `feat(cli)!: drop legacy config`) and/or include a `BREAKING CHANGE:` footer.
5. **Atomicity**: Keep commits small, focused, and aligned with a single virtual branch/lane in GitButler.
6. **Pull requests**: PR titles must also pass the Conventional Commits format check in CI.

## Commit Body & Wrapping

1. **Blank separator line**: Separate the subject from the body with exactly one blank line (enforced by `.githooks/commit-msg` and CI).
2. **72-character wrap**: Wrap prose lines in the body at **72 characters**. URLs (`http://`/`https://`), fenced code blocks (```` ``` ````), Markdown tables (`| ...`), and trailers are exempt.
3. **Explain *why*, not *what***: Require a concise body explaining motivation, trade-offs, or invariants for non-trivial `feat`, `fix`, `refactor`, and `perf` commits. Trivial `docs`, `chore`, or `style` changes may omit the body.

## Footers & Trailers

Use standard trailers at the end of the commit message after a blank line:

- `BREAKING CHANGE: <summary>` — Documents incompatible API/CLI/behavior changes.
- `Closes #<n>` — Links and auto-closes an issue when merged into the default branch.
- `Refs #<n>` — References a related issue without closing it.
