import { spawnSync } from "node:child_process";

export interface LabelSpec {
  readonly name: string;
  readonly color: string;
  readonly description: string;
}

export const STANDARD_LABELS: readonly LabelSpec[] = [
  {
    name: "feat",
    color: "0e8a16",
    description: "New feature or enhancement",
  },
  {
    name: "fix",
    color: "d73a4a",
    description: "Bug fix",
  },
  {
    name: "docs",
    color: "0075ca",
    description: "Documentation improvements",
  },
  {
    name: "refactor",
    color: "5319e7",
    description: "Code restructuring without behavior change",
  },
  {
    name: "perf",
    color: "1d76db",
    description: "Performance improvement",
  },
  {
    name: "chore",
    color: "ededed",
    description: "Maintenance and tooling tasks",
  },
  {
    name: "ci",
    color: "bfd4f2",
    description: "CI/CD workflows and automation",
  },
  {
    name: "security",
    color: "b60205",
    description: "Security hardening or vulnerability fix",
  },
  {
    name: "breaking",
    color: "e11d48",
    description: "Breaking API or behavior change",
  },
  {
    name: "dependencies",
    color: "0366d6",
    description: "Dependency updates",
  },
  {
    name: "needs-triage",
    color: "fbca04",
    description: "Needs maintainer triage or review",
  },
  {
    name: "slop-review",
    color: "f97316",
    description: "Flagged by automated PR quality/slop heuristics",
  },
  {
    name: "slop-override",
    color: "0e8a16",
    description: "Maintainer override for slop detector gate",
  },
  {
    name: "stack",
    color: "7057ff",
    description: "Stacked PR targeting a parent feature branch (merge bottom-up)",
  },
];

export const DUPLICATE_DEFAULT_LABELS: readonly string[] = [
  "bug",
  "documentation",
  "enhancement",
];

export const DEFAULT_REQUIRED_CHECKS: readonly string[] = [
  "commits / Validate Conventional Commits",
  "ast-grep / ast-grep Scan",
];

export interface CommandOutput {
  readonly status: number;
  readonly stdout: string;
  readonly stderr: string;
}

export type CommandRunner = (
  args: readonly string[],
  stdin?: string,
) => CommandOutput;

export const defaultGhRunner: CommandRunner = (args, stdin) => {
  const res = spawnSync("gh", args, {
    input: stdin,
    encoding: "utf8",
  });
  return {
    status: res.status ?? 1,
    stdout: res.stdout ?? "",
    stderr: res.stderr ?? (res.error !== undefined ? res.error.message : ""),
  };
};

/**
 * Creates a `gh` command runner scoped to an optional working directory.
 */
export function createGhRunner(cwd?: string): CommandRunner {
  if (cwd === undefined) {
    return defaultGhRunner;
  }
  return (args, stdin) => {
    const res = spawnSync("gh", args, {
      cwd,
      input: stdin,
      encoding: "utf8",
    });
    return {
      status: res.status ?? 1,
      stdout: res.stdout ?? "",
      stderr: res.stderr ?? (res.error !== undefined ? res.error.message : ""),
    };
  };
}

export interface RulesetPayload {
  readonly name: string;
  readonly target: "branch" | "tag";
  readonly enforcement: "active";
  readonly bypass_actors?: readonly {
    readonly actor_id: number;
    readonly actor_type: "RepositoryRole";
    readonly bypass_mode: "always";
  }[];
  readonly conditions: {
    readonly ref_name: {
      readonly include: readonly string[];
      readonly exclude: readonly string[];
    };
  };
  readonly rules: readonly Record<string, unknown>[];
}

/**
 * Builds the `protect-main` branch ruleset payload enforcing linear history,
 * PRs, status checks, and repository admin bypass.
 */
export function buildMainRulesetPayload(
  requiredChecks: readonly string[],
): RulesetPayload {
  const rules: Record<string, unknown>[] = [
    { type: "deletion" },
    { type: "non_fast_forward" },
    { type: "required_linear_history" },
    {
      type: "pull_request",
      parameters: {
        required_approving_review_count: 0,
        dismiss_stale_reviews_on_push: false,
        require_code_owner_review: false,
        require_last_push_approval: false,
        required_review_thread_resolution: true,
      },
    },
  ];

  if (requiredChecks.length > 0) {
    rules.push({
      type: "required_status_checks",
      parameters: {
        strict_required_status_checks_policy: true,
        do_not_enforce_on_create: false,
        required_status_checks: requiredChecks.map((context) => ({
          context,
        })),
      },
    });
  }

  return {
    name: "protect-main",
    target: "branch",
    enforcement: "active",
    bypass_actors: [
      {
        actor_id: 5,
        actor_type: "RepositoryRole",
        bypass_mode: "always",
      },
    ],
    conditions: {
      ref_name: {
        include: ["~DEFAULT_BRANCH"],
        exclude: [],
      },
    },
    rules,
  };
}

/**
 * Builds the `protect-semver-tags` tag ruleset making `v*` tags immutable.
 */
export function buildTagRulesetPayload(): RulesetPayload {
  return {
    name: "protect-semver-tags",
    target: "tag",
    enforcement: "active",
    conditions: {
      ref_name: {
        include: ["refs/tags/v*"],
        exclude: [],
      },
    },
    rules: [
      { type: "deletion" },
      { type: "update" },
      { type: "non_fast_forward" },
    ],
  };
}

function runChecked(
  runner: CommandRunner,
  args: readonly string[],
  stdin?: string,
): string {
  const res = runner(args, stdin);
  if (res.status !== 0) {
    const detail = res.stderr.trim() || res.stdout.trim() || `exit ${res.status}`;
    throw new Error(`gh ${args.join(" ")} failed: ${detail}`);
  }
  return res.stdout;
}

/**
 * Detects `<owner>/<repo>` from the current working directory using `gh repo view`.
 */
export function detectRepoName(runner: CommandRunner = defaultGhRunner): string {
  const out = runChecked(runner, [
    "repo",
    "view",
    "--json",
    "nameWithOwner",
    "--jq",
    ".nameWithOwner",
  ]).trim();
  if (out.length === 0 || !out.includes("/")) {
    throw new Error("Unable to detect GitHub repository. Pass --repo <owner/name>.");
  }
  return out;
}

interface ExistingRuleset {
  readonly id: number;
  readonly name: string;
}

function parseExistingRulesets(rawJson: string): readonly ExistingRuleset[] {
  const trimmed = rawJson.trim();
  if (trimmed.length === 0) {
    return [];
  }
  const parsed: unknown = JSON.parse(trimmed);
  if (!Array.isArray(parsed)) {
    return [];
  }
  const result: ExistingRuleset[] = [];
  for (const item of parsed) {
    if (typeof item === "object" && item !== null) {
      const rec = item as Record<string, unknown>;
      const id = rec["id"];
      const name = rec["name"];
      if (typeof id === "number" && typeof name === "string") {
        result.push({ id, name });
      }
    }
  }
  return result;
}

export interface GitHubApplyOptions {
  readonly repo?: string;
  readonly cwd?: string;
  readonly requiredChecks?: readonly string[];
  readonly dryRun: boolean;
  readonly runner?: CommandRunner;
}

export interface GitHubApplyStep {
  readonly description: string;
  readonly status: "applied" | "planned" | "skipped";
}

export interface GitHubApplyResult {
  readonly repo: string;
  readonly steps: readonly GitHubApplyStep[];
}

/**
 * Declaratively applies repository merge settings, Actions workflow permissions,
 * security settings, standard labels, and branch/tag rulesets via `gh`.
 */
export function applyGitHubGovernance(
  options: GitHubApplyOptions,
): GitHubApplyResult {
  const runner = options.runner ?? createGhRunner(options.cwd);
  const repo = options.repo ?? detectRepoName(runner);
  const checks = options.requiredChecks ?? DEFAULT_REQUIRED_CHECKS;
  const steps: GitHubApplyStep[] = [];

  const applyStep = (
    description: string,
    args: readonly string[],
    stdin?: string,
  ): void => {
    if (options.dryRun) {
      steps.push({ description, status: "planned" });
      return;
    }
    runChecked(runner, args, stdin);
    steps.push({ description, status: "applied" });
  };

  // 1. Repository & merge settings
  applyStep(
    "Configure squash-only merges, auto-delete branches, auto-merge, disable wiki",
    ["api", "--method", "PATCH", `repos/${repo}`, "--input", "-"],
    JSON.stringify({
      allow_squash_merge: true,
      allow_merge_commit: false,
      allow_rebase_merge: false,
      squash_merge_commit_title: "PR_TITLE",
      squash_merge_commit_message: "COMMIT_MESSAGES",
      delete_branch_on_merge: true,
      allow_auto_merge: true,
      has_wiki: false,
    }),
  );

  // 2. Actions workflow permissions
  applyStep(
    "Set Actions default token permissions to read and allow PR creation",
    ["api", "--method", "PUT", `repos/${repo}/actions/permissions/workflow`, "--input", "-"],
    JSON.stringify({
      default_workflow_permissions: "read",
      can_approve_pull_request_reviews: true,
    }),
  );

  // 3. Security settings
  applyStep("Enable Dependabot vulnerability alerts", [
    "api",
    "--method",
    "PUT",
    `repos/${repo}/vulnerability-alerts`,
  ]);
  applyStep("Enable Dependabot automated security fixes", [
    "api",
    "--method",
    "PUT",
    `repos/${repo}/automated-security-fixes`,
  ]);
  if (options.dryRun) {
    steps.push({
      description: "Enable private vulnerability reporting",
      status: "planned",
    });
  } else {
    const pvrArgs = [
      "api",
      "--method",
      "PUT",
      `repos/${repo}/private-vulnerability-reporting`,
    ] as const;
    const pvrRes = runner(pvrArgs);
    if (pvrRes.status === 0) {
      steps.push({
        description: "Enable private vulnerability reporting",
        status: "applied",
      });
    } else {
      const detail = `${pvrRes.stderr}\n${pvrRes.stdout}`.toLowerCase();
      if (
        detail.includes("422") ||
        detail.includes("private") ||
        detail.includes("not supported") ||
        detail.includes("disabled")
      ) {
        steps.push({
          description: "Enable private vulnerability reporting (unsupported on private repo)",
          status: "skipped",
        });
      } else {
        throw new Error(
          `gh ${pvrArgs.join(" ")} failed: ${pvrRes.stderr.trim() || pvrRes.stdout.trim() || `exit ${pvrRes.status}`}`,
        );
      }
    }
  }

  // 4. Standard labels + prune duplicate GitHub defaults
  for (const label of STANDARD_LABELS) {
    applyStep(`Ensure label "${label.name}"`, [
      "label",
      "create",
      label.name,
      "--repo",
      repo,
      "--color",
      label.color,
      "--description",
      label.description,
      "--force",
    ]);
  }

  for (const dupName of DUPLICATE_DEFAULT_LABELS) {
    if (options.dryRun) {
      steps.push({
        description: `Prune duplicate default label "${dupName}"`,
        status: "planned",
      });
      continue;
    }
    const delArgs = ["label", "delete", dupName, "--repo", repo, "--yes"] as const;
    const delRes = runner(delArgs);
    if (delRes.status === 0) {
      steps.push({
        description: `Prune duplicate default label "${dupName}"`,
        status: "applied",
      });
    } else {
      const detail = `${delRes.stderr}\n${delRes.stdout}`.toLowerCase();
      if (detail.includes("404") || detail.includes("not found")) {
        steps.push({
          description: `Prune duplicate default label "${dupName}" (not present)`,
          status: "skipped",
        });
      } else {
        throw new Error(
          `gh ${delArgs.join(" ")} failed: ${delRes.stderr.trim() || delRes.stdout.trim() || `exit ${delRes.status}`}`,
        );
      }
    }
  }

  // 5. Branch & tag rulesets (idempotent create or update)
  const rulesetsToSync: readonly RulesetPayload[] = [
    buildMainRulesetPayload(checks),
    buildTagRulesetPayload(),
  ];

  const existingByName = new Map<string, number>();
  if (!options.dryRun) {
    const rawRulesets = runChecked(runner, ["api", `repos/${repo}/rulesets`]);
    for (const rs of parseExistingRulesets(rawRulesets)) {
      existingByName.set(rs.name, rs.id);
    }
  }

  for (const payload of rulesetsToSync) {
    const existingId = existingByName.get(payload.name);
    if (existingId !== undefined) {
      applyStep(
        `Update ruleset "${payload.name}" (id ${existingId})`,
        ["api", "--method", "PUT", `repos/${repo}/rulesets/${existingId}`, "--input", "-"],
        JSON.stringify(payload),
      );
    } else {
      applyStep(
        `Create ruleset "${payload.name}"`,
        ["api", "--method", "POST", `repos/${repo}/rulesets`, "--input", "-"],
        JSON.stringify(payload),
      );
    }
  }

  return { repo, steps };
}

export interface GitHubAuditCheck {
  readonly id: string;
  readonly status: "pass" | "fail";
  readonly summary: string;
  readonly detail?: string;
  readonly remediation?: string;
}

export interface GitHubAuditOptions {
  readonly repo?: string;
  readonly cwd?: string;
  readonly runner?: CommandRunner;
}

export interface GitHubAuditResult {
  readonly repo: string;
  readonly checks: readonly GitHubAuditCheck[];
}

function parseJsonSafe(raw: string):
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly error: string } {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { ok: true, value: undefined };
  }
  try {
    return { ok: true, value: JSON.parse(trimmed) as unknown };
  } catch (err: unknown) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

function asRecordValue(value: unknown): Record<string, unknown> | undefined {
  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return undefined;
}

/**
 * Performs a read-only audit of repository merge settings, Actions workflow
 * permissions, vulnerability alerts, standard labels, and active rulesets.
 */
export function auditGitHubGovernance(
  options: GitHubAuditOptions = {},
): GitHubAuditResult {
  const runner = options.runner ?? createGhRunner(options.cwd);
  const repo = options.repo ?? detectRepoName(runner);
  const remediation = `Run: rules github apply --repo ${repo}`;
  const checks: GitHubAuditCheck[] = [];

  // 1. Repository merge settings
  const repoRes = runner(["api", `repos/${repo}`]);
  if (repoRes.status !== 0) {
    checks.push({
      id: "github/repo-settings",
      status: "fail",
      summary: "Repository settings could not be queried",
      detail: repoRes.stderr.trim() || `exit ${repoRes.status}`,
      remediation,
    });
  } else {
    const parsedRepo = parseJsonSafe(repoRes.stdout);
    if (!parsedRepo.ok) {
      checks.push({
        id: "github/repo-settings",
        status: "fail",
        summary: "Repository settings returned invalid JSON",
        detail: parsedRepo.error,
        remediation,
      });
    } else {
      const rec = asRecordValue(parsedRepo.value) ?? {};
      const expected: readonly [string, unknown][] = [
        ["allow_squash_merge", true],
        ["allow_merge_commit", false],
        ["allow_rebase_merge", false],
        ["squash_merge_commit_title", "PR_TITLE"],
        ["squash_merge_commit_message", "COMMIT_MESSAGES"],
        ["delete_branch_on_merge", true],
        ["allow_auto_merge", true],
        ["has_wiki", false],
      ];
      const mismatched = expected
        .filter(([key, val]) => rec[key] !== val)
        .map(([key, val]) => `${key}=${String(rec[key])} (expected ${String(val)})`);
      checks.push(
        mismatched.length === 0
          ? {
              id: "github/repo-settings",
              status: "pass",
              summary: "Squash-only merges, auto-delete, auto-merge, and wiki-off match standard",
            }
          : {
              id: "github/repo-settings",
              status: "fail",
              summary: "Repository merge/feature settings drifted from standard",
              detail: mismatched.join("; "),
              remediation,
            },
      );
    }
  }

  // 2. Actions workflow permissions
  const actionsRes = runner(["api", `repos/${repo}/actions/permissions/workflow`]);
  if (actionsRes.status !== 0) {
    checks.push({
      id: "github/actions-permissions",
      status: "fail",
      summary: "Actions workflow permissions could not be queried",
      detail: actionsRes.stderr.trim() || `exit ${actionsRes.status}`,
      remediation,
    });
  } else {
    const parsedActions = parseJsonSafe(actionsRes.stdout);
    if (!parsedActions.ok) {
      checks.push({
        id: "github/actions-permissions",
        status: "fail",
        summary: "Actions workflow permissions returned invalid JSON",
        detail: parsedActions.error,
        remediation,
      });
    } else {
      const rec = asRecordValue(parsedActions.value) ?? {};
      const permOk = rec["default_workflow_permissions"] === "read";
      const prOk = rec["can_approve_pull_request_reviews"] === true;
      checks.push(
        permOk && prOk
          ? {
              id: "github/actions-permissions",
              status: "pass",
              summary: "Actions default permissions set to read with PR creation enabled",
            }
          : {
              id: "github/actions-permissions",
              status: "fail",
              summary: "Actions workflow permissions drifted from standard",
              detail: `default_workflow_permissions=${String(rec["default_workflow_permissions"])}, can_approve_pull_request_reviews=${String(rec["can_approve_pull_request_reviews"])}`,
              remediation,
            },
      );
    }
  }

  // 3. Dependabot vulnerability alerts
  const vulnRes = runner(["api", `repos/${repo}/vulnerability-alerts`]);
  checks.push(
    vulnRes.status === 0
      ? {
          id: "github/vulnerability-alerts",
          status: "pass",
          summary: "Dependabot vulnerability alerts are enabled",
        }
      : {
          id: "github/vulnerability-alerts",
          status: "fail",
          summary: "Dependabot vulnerability alerts are not enabled",
          detail: vulnRes.stderr.trim() || `exit ${vulnRes.status}`,
          remediation,
        },
  );

  // 4. Standard labels
  const labelsRes = runner([
    "label",
    "list",
    "--repo",
    repo,
    "--limit",
    "200",
    "--json",
    "name",
  ]);
  if (labelsRes.status !== 0) {
    checks.push({
      id: "github/labels",
      status: "fail",
      summary: "Repository labels could not be queried",
      detail: labelsRes.stderr.trim() || `exit ${labelsRes.status}`,
      remediation,
    });
  } else {
    const parsedLabels = parseJsonSafe(labelsRes.stdout);
    if (!parsedLabels.ok) {
      checks.push({
        id: "github/labels",
        status: "fail",
        summary: "Repository labels returned invalid JSON",
        detail: parsedLabels.error,
        remediation,
      });
    } else {
      const present = new Set<string>();
      if (Array.isArray(parsedLabels.value)) {
        for (const item of parsedLabels.value) {
          const rec = asRecordValue(item);
          const name = rec?.["name"];
          if (typeof name === "string") {
            present.add(name);
          }
        }
      }
      const missing = STANDARD_LABELS.map((l) => l.name).filter(
        (name) => !present.has(name),
      );
      const duplicatesPresent = DUPLICATE_DEFAULT_LABELS.filter((name) =>
        present.has(name),
      );
      const details: string[] = [];
      if (missing.length > 0) {
        details.push(`missing: ${missing.join(", ")}`);
      }
      if (duplicatesPresent.length > 0) {
        details.push(`duplicate defaults present: ${duplicatesPresent.join(", ")}`);
      }
      checks.push(
        details.length === 0
          ? {
              id: "github/labels",
              status: "pass",
              summary: `All ${STANDARD_LABELS.length} standard labels are present and no duplicate defaults remain`,
            }
          : {
              id: "github/labels",
              status: "fail",
              summary: `Label taxonomy drifted (${details.length} issue(s))`,
              detail: details.join("; "),
              remediation,
            },
      );
    }
  }

  // 5. Branch & tag rulesets
  const rulesetsRes = runner(["api", `repos/${repo}/rulesets`]);
  if (rulesetsRes.status !== 0) {
    checks.push({
      id: "github/rulesets",
      status: "fail",
      summary: "Repository rulesets could not be queried",
      detail: rulesetsRes.stderr.trim() || `exit ${rulesetsRes.status}`,
      remediation,
    });
  } else {
    const parsedRulesets = parseJsonSafe(rulesetsRes.stdout);
    if (!parsedRulesets.ok) {
      checks.push({
        id: "github/rulesets",
        status: "fail",
        summary: "Repository rulesets returned invalid JSON",
        detail: parsedRulesets.error,
        remediation,
      });
    } else {
      const activeNames = new Set<string>();
      if (Array.isArray(parsedRulesets.value)) {
        for (const item of parsedRulesets.value) {
          const rec = asRecordValue(item);
          if (
            typeof rec?.["name"] === "string" &&
            rec["enforcement"] === "active"
          ) {
            activeNames.add(rec["name"]);
          }
        }
      }
      const missingRulesets = ["protect-main", "protect-semver-tags"].filter(
        (name) => !activeNames.has(name),
      );
      checks.push(
        missingRulesets.length === 0
          ? {
              id: "github/rulesets",
              status: "pass",
              summary: "protect-main and protect-semver-tags rulesets are active",
            }
          : {
              id: "github/rulesets",
              status: "fail",
              summary: `Missing or inactive required ruleset(s): ${missingRulesets.join(", ")}`,
              remediation,
            },
      );
    }
  }

  return { repo, checks };
}
