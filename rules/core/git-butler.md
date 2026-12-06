# GitButler (`but`) Workflow Rules

Use GitButler CLI (`but` 0.23+) as the primary version-control interface in every repository initialized with GitButler. For the full command, CLI-ID, and workflow reference, see [GitButler CLI Skill](git-butler-skill/SKILL.md).

## Required `but` Commands

Prefer `but` for all workspace, branching, committing, history editing, and remote synchronization tasks:

- Inspect state and diffs: `but status`, `but diff`, `but show <id>`
- Branch & stack management: `but branch`, `but apply`, `but unapply`, `but clean`
- Committing & rewriting: `but commit -m "<msg>"`, `but amend`, `but absorb`, `but squash`, `but split`, `but move`, `but reword`, `but uncommit`
- Recovery: `but oplog`, `but undo`, `but redo`
- Remote & PR operations: `but pull`, `but push`, `but pr`
- Machine-readable output for agents: pass `--json` (and `--status-after` on mutations when subsequent steps need updated CLI IDs; see `but help cli-ids`).

## Banned `git` Write Commands

Do **not** use raw `git` commands that mutate branches, index, commits, or remotes inside a GitButler-managed workspace:

- `git add`
- `git commit`
- `git checkout`
- `git switch`
- `git restore`
- `git branch` (creating, deleting, or renaming branches)
- `git merge`
- `git rebase`
- `git reset`
- `git clean`
- `git revert`
- `git stash`
- `git cherry-pick`
- `git fetch`
- `git push`
- `git pull`

`but` 0.23+ works directly in existing Git repositories without a separate setup command. If the target branch is missing, configure it with `but config target origin/main`.

## Bootstrap Exception (Empty Remote)

`but push` inherits its push remote from the configured Target Branch (for example `origin/main`, inspectable via `but config target` and `but config push-remote`).

On a brand-new repository whose remote has no `main` branch yet, `but push` cannot resolve a target/push remote until the initial branch exists upstream:

1. Perform the one-time initial push (`gh repo create ... --push` or `git push -u origin main`) so `origin/main` exists.
2. From that point onward, use `but` exclusively (`but branch`, `but commit`, `but push`, `but pr`, `but merge`) for all mutations.

## Branch Naming Convention

Name virtual and stacked branches using `<type>/<short-slug>` in lowercase kebab-case matching Conventional Commit types:

### Good Branch Names

- `feat/oxlint-config`
- `fix/commit-msg-wrap`
- `docs/security-policy`
- `refactor/sync-engine`
- `ci/pin-action-shas`
- `chore/update-bun`

### Bad Branch Names

- `new-feature` (missing `<type>/` prefix)
- `Feature/Oxlint` (uppercase characters)
- `wip` (non-descriptive, missing prefix)
- `fix_bug_123` (underscores instead of `<type>/<slug>`)

## Workflow Examples

Fast-path selective commit onto a new branch:

```sh
but diff
but commit -b feat/oxlint-config -m "feat(ts): add oxlint template" uvw:2e4
```

Stacked PR workflow with auto-merge and post-merge sync:

```sh
but branch new feat/base-types
but commit -m "feat(cli): extract linter option type"
but pr new
but pr auto-merge
# After PR merges on GitHub:
but pull
```

## GitHub Forge Integration (`but pr`)

1. Authenticate once with `but config forge auth`.
2. Configure `.github/PULL_REQUEST_TEMPLATE.md` via `but pr template`.
3. Open PRs (including stacked PRs) with `but pr new` or `but pr -d` (draft).
4. Toggle draft state and auto-merge from the terminal via `but pr set-ready`, `but pr set-draft`, and `but pr auto-merge`.
5. Reconcile merged PRs and update remaining stacked branches with `but pull`.

## Banned Hook-Bypass Flags

Never bypass `pre-commit` or `commit-msg` hooks:

- Never pass `--no-hooks` or `--no-verify` to `but commit` or `git commit`.

## Allowed Read-Only `git` Commands

Read-only `git` inspection commands are permitted when `but` does not provide the needed view:

- `git log`
- `git blame`
- `git show`
- `git rev-parse`
- `git config --get`
