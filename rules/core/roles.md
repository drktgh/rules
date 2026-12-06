# Repository Roles, AI Attribution & Slop Policy

`drktgh` repositories standardize on six GitHub-native user scopes mapped directly to GitHub's `author_association` and repository permissions.

## Role Definitions

| Role | GitHub Mapping | Scope & Permissions | AI Attribution | Slop Detector Tier |
| --- | --- | --- | --- | --- |
| **`owner`** | `OWNER` | Repository admin; may bypass `protect-main` (`but merge`) for solo work | Optional (`Assisted-by:` if used) | Advisory only (comments/summary, never fails CI) |
| **`maintainer`** *(covers co-maintainer)* | `MEMBER`, `COLLABORATOR` (write/maintain) | Reviews & merges PRs, manages releases, may apply `slop-override` | Optional (`Assisted-by:` if used) | Advisory only (never fails CI) |
| **`triager`** | `COLLABORATOR` (triage) | Labels, closes duplicates, applies `needs-triage` / `slop-review` | Required if opening code PRs (`Assisted-by:`) | Advisory if team member; strict on fork PRs |
| **`contributor`** | `CONTRIBUTOR`, `FIRST_TIME_CONTRIBUTOR`, `FIRST_TIMER`, `NONE` (PRs) | Opens fork PRs; `but` optional on fork, strict CI/AST/commit gates | **Mandatory** (`Assisted-by:` trailer + PR checklist) | **Strict** (`score >= 5` fails CI unless `slop-override`) |
| **`user`** | `NONE`, `FIRST_TIME_USER` (Issues/Discussions) | Files bug reports & feature requests via structured Issue forms | N/A | Excluded (PRs only) |
| **`bot`** | Trusted automation (`dependabot[bot]`, `github-actions[bot]`, `renovate[bot]`, `release-please[bot]`) | Scoped automated PRs (`chore(deps)`, `chore(main): release`) | N/A | **Skipped** |

## Human-Only Contributors Sidebar (`Assisted-by:` vs. `Co-authored-by:`)

- **Do NOT use `Co-authored-by:` for AI coding tools** (for example `Co-authored-by: Claude <noreply@anthropic.com>`). GitHub parses `Co-authored-by:` emails into the repository's **Contributors** graph and sidebar, polluting human contributor lists with AI accounts.
- **Use `Assisted-by: <Tool (Model)>` instead** for AI attribution in commits (for example `Assisted-by: Claude Code (Claude)` or `Assisted-by: Antigravity (Gemini)`).
- Reserve `Co-authored-by: Name <email>` strictly for **human** co-authors.
- `.githooks/commit-msg` and `reusable-commits.yml` reject AI `Co-authored-by:` trailers automatically.

## Slop Detector Policy

The deterministic Slop Detector (`bun run rules slop check` / `reusable-slop-check.yml`) helps **maintainers** triage low-effort or unverified PRs using six objective signals (no LLM API calls required):

1. **`checklist-test-mismatch` (`+3`)**: PR checked "Added or updated tests" while changing zero test files.
2. **`check-weakening` (`+3`)**: Diff introduces `@ts-ignore`, `@ts-expect-error`, `eslint-disable`, `oxlint-disable`, `biome-ignore`, `#[allow(...)]`, `//nolint`, or `test.skip` / `.only`.
3. **`tautological-test` (`+3`)**: Diff introduces vacuous assertions (`expect(true).toBe(true)`, `assert!(true)`, `assert_eq!(1, 1)`).
4. **`drive-by-bloat` (`+2`)**: External `contributor` opens a large PR (`> 500` added lines or `> 15` files) without a linked issue (`Closes #N` / `Refs #N`).
5. **`ai-prose-and-comments` (`+2`)**: PR body has repeated AI filler clichés or >= 5 emoji bullets, or code diff adds >= 3 trivial narrator comments (`// Initialize the ...`).
6. **`ai-attribution-hygiene` (`+2`)**: Untouched AI boilerplate (`Generated with [Claude Code]`, AI `Co-authored-by:`), or strong AI signals from an external `contributor` with no `Assisted-by:` disclosure. Honest `Assisted-by:` disclosure receives **0 penalty**.

### Response Tiers

- **Score `0–2` (`clean`)**: Passes silently.
- **Score `3–4` (`warning`)**: Posts/updates a neutral factual summary comment and applies `needs-triage` (exit `0`).
- **Score `>= 5` (`high`)**: Applies `needs-triage` + `slop-review` and fails CI (exit `1`) for `contributor` PRs unless a maintainer adds `slop-override` (advisory-only for `owner`/`maintainer`).
