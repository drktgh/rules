export type StackId = "core" | "ts" | "effect" | "go" | "rust";

export type TsLinter = "oxlint" | "biome";

export type AgentTarget =
  | "antigravity"
  | "claude"
  | "codex"
  | "opencode"
  | "pi";

export const AGENT_ORDER: readonly AgentTarget[] = [
  "antigravity",
  "claude",
  "codex",
  "opencode",
  "pi",
];

export const DEFAULT_AGENTS: readonly AgentTarget[] = [
  "antigravity",
  "claude",
  "codex",
];

function isAgentTarget(value: string): value is AgentTarget {
  return (AGENT_ORDER as readonly string[]).includes(value);
}

/**
 * Parses a comma-separated `--agents` argument (`none`, `all`, or specific
 * agent names) into a deduplicated list in canonical order.
 */
export function parseAgents(csv: string): readonly AgentTarget[] {
  const normalized = csv.trim().toLowerCase();
  if (normalized === "" || normalized === "none") {
    return [];
  }
  if (normalized === "all") {
    return AGENT_ORDER;
  }

  const selected = new Set<AgentTarget>();
  for (const raw of normalized.split(",")) {
    const item = raw.trim();
    if (item.length === 0) {
      continue;
    }
    if (!isAgentTarget(item)) {
      throw new Error(
        `Unknown agent "${item}". Valid agents: ${AGENT_ORDER.join(", ")}, all, none`,
      );
    }
    selected.add(item);
  }
  return AGENT_ORDER.filter((id) => selected.has(id));
}

/**
 * Parses interactive prompt input for agent adapter selection.
 * Blank input returns `DEFAULT_AGENTS` (`antigravity, claude, codex`).
 */
export function parseAgentsChoice(input: string): readonly AgentTarget[] {
  const normalized = input.trim().toLowerCase();
  if (normalized === "" || normalized === "default") {
    return DEFAULT_AGENTS;
  }
  return parseAgents(normalized);
}

export interface TemplateMapping {
  readonly source: string;
  readonly target: string;
}

export const TS_LINTER_TEMPLATES: Record<TsLinter, readonly TemplateMapping[]> = {
  oxlint: [
    {
      source: "templates/typescript/.oxlintrc.json",
      target: ".oxlintrc.json",
    },
    {
      source: "templates/typescript/.oxfmtrc.json",
      target: ".oxfmtrc.json",
    },
  ],
  biome: [
    {
      source: "templates/typescript/biome.json",
      target: "biome.json",
    },
  ],
};

/**
 * Validates a `--ts-linter` flag value (`oxlint` or `biome`).
 */
export function parseTsLinter(value: string): TsLinter {
  const normalized = value.trim().toLowerCase();
  if (normalized === "oxlint" || normalized === "biome") {
    return normalized;
  }
  throw new Error(
    `Unknown TypeScript linter "${value}". Valid choices: oxlint, biome`,
  );
}

/**
 * Parses interactive prompt input for TypeScript linter selection.
 * Blank or `"1"` selects `oxlint`; `"2"` selects `biome`.
 */
export function parseLinterChoice(input: string): TsLinter {
  const normalized = input.trim().toLowerCase();
  if (normalized === "" || normalized === "1" || normalized === "oxlint") {
    return "oxlint";
  }
  if (normalized === "2" || normalized === "biome") {
    return "biome";
  }
  throw new Error(
    `Invalid choice "${input}". Enter 1 (oxlint) or 2 (biome).`,
  );
}

export interface RuleDocRef {
  readonly source: string;
  readonly target: string;
  readonly title: string;
  readonly summary: string;
}

export interface StackDefinition {
  readonly id: StackId;
  readonly description: string;
  readonly dependsOn: readonly StackId[];
  readonly ruleDocs: readonly RuleDocRef[];
  readonly ruleDirs?: readonly string[];
  readonly skillDirs?: readonly string[];
  readonly astGrepDir?: string;
  readonly templates: readonly TemplateMapping[];
}

export const STACK_ORDER: readonly StackId[] = [
  "core",
  "ts",
  "effect",
  "go",
  "rust",
];

export const STACKS: Record<StackId, StackDefinition> = {
  core: {
    id: "core",
    description: "GitButler (`but`) workflow, Conventional Commits, and CI governance",
    dependsOn: [],
    ruleDocs: [
      {
        source: "rules/core/git-butler.md",
        target: ".rules/core/git-butler.md",
        title: "GitButler Workflow",
        summary: "Require `but` for VCS mutations; ban raw git writes and `--no-hooks`.",
      },
      {
        source: "rules/core/commits.md",
        target: ".rules/core/commits.md",
        title: "Commit Messages",
        summary: "Enforce Conventional Commits (`type(scope): subject`, <= 72 chars).",
      },
      {
        source: "rules/core/ci.md",
        target: ".rules/core/ci.md",
        title: "CI & Governance",
        summary: "Use reusable governance workflows and preserve check integrity.",
      },
      {
        source: "rules/core/github.md",
        target: ".rules/core/github.md",
        title: "GitHub Governance",
        summary: "Community files, squash-only PRs, protected main & v* tags, release-please, SHA-pinned CI.",
      },
      {
        source: "rules/core/agents.md",
        target: ".rules/core/agents.md",
        title: "Agent Behavior",
        summary: "Read first, minimal diffs, verify before done, external contributor AI attribution.",
      },
      {
        source: "rules/core/roles.md",
        target: ".rules/core/roles.md",
        title: "Repository Roles & Slop Policy",
        summary: "GitHub-native roles, Assisted-by AI attribution, and tiered PR slop checks.",
      },
    ],
    ruleDirs: ["core/git-butler-skill"],
    skillDirs: ["commit-craft", "github-governance"],
    templates: [
      {
        source: "templates/github/README.template.md",
        target: "README.md",
      },
      {
        source: "templates/github/CHANGELOG.md",
        target: "CHANGELOG.md",
      },
      {
        source: "templates/github/FUNDING.yml",
        target: ".github/FUNDING.yml",
      },
      {
        source: "templates/github/release-please-config.json",
        target: "release-please-config.json",
      },
      {
        source: "templates/github/.release-please-manifest.json",
        target: ".release-please-manifest.json",
      },
    ],
  },
  ts: {
    id: "ts",
    description: "Bun-first strict TypeScript rules (Oxlint+Oxfmt or Biome) and AST checks",
    dependsOn: ["core"],
    ruleDocs: [
      {
        source: "rules/typescript/rules.md",
        target: ".rules/typescript/rules.md",
        title: "TypeScript Rules",
        summary: "Bun-first, strict compiler flags, Oxlint+Oxfmt or Biome, no `any`, no `!`, no `console.log`.",
      },
    ],
    astGrepDir: "typescript",
    templates: [],
  },
  effect: {
    id: "effect",
    description: "Effect-TS idioms (`effect.solutions`, `@effect/language-service`) and AST checks",
    dependsOn: ["ts"],
    ruleDocs: [
      {
        source: "rules/effect-ts/rules.md",
        target: ".rules/effect-ts/rules.md",
        title: "Effect-TS Rules",
        summary: "`Effect.gen`, `Schema.TaggedError`, `Context.Service`/`Layer`, `effect.solutions`.",
      },
    ],
    astGrepDir: "effect-ts",
    skillDirs: ["effect-ts"],
    templates: [
      {
        source: "templates/effect-ts/tsconfig.effect.json",
        target: "tsconfig.json",
      },
    ],
  },
  go: {
    id: "go",
    description: "Strict Go rules (`slog`, `golangci-lint`, `-race`) and AST checks",
    dependsOn: ["core"],
    ruleDocs: [
      {
        source: "rules/golang/rules.md",
        target: ".rules/golang/rules.md",
        title: "Go Rules",
        summary: "Structured `log/slog`, wrapped errors, no `panic` or `context.TODO()`.",
      },
    ],
    astGrepDir: "golang",
    skillDirs: ["go-standards"],
    templates: [
      {
        source: "templates/golang/.golangci.yml",
        target: ".golangci.yml",
      },
    ],
  },
  rust: {
    id: "rust",
    description: "Strict Rust rules (mandatory `tracing`, pedantic clippy) and AST checks",
    dependsOn: ["core"],
    ruleDocs: [
      {
        source: "rules/rust/rules.md",
        target: ".rules/rust/rules.md",
        title: "Rust Rules",
        summary: "Mandatory `tracing`, clippy pedantic, no `.unwrap()`, `dbg!()`, or `println!`.",
      },
    ],
    astGrepDir: "rust",
    skillDirs: ["rust-standards"],
    templates: [
      {
        source: "templates/rust/clippy.toml",
        target: "clippy.toml",
      },
    ],
  },
};

function isStackId(value: string): value is StackId {
  return Object.prototype.hasOwnProperty.call(STACKS, value);
}

/**
 * Validates requested stack identifiers, expands dependencies (always including
 * `core`), and returns a deduplicated list in canonical order.
 */
export function resolveStacks(requested: readonly string[]): readonly StackId[] {
  const selected = new Set<StackId>(["core"]);

  const visit = (stackId: StackId): void => {
    const def = STACKS[stackId];
    for (const dep of def.dependsOn) {
      if (!selected.has(dep)) {
        selected.add(dep);
        visit(dep);
      }
    }
    selected.add(stackId);
  };

  for (const raw of requested) {
    const trimmed = raw.trim();
    if (trimmed.length === 0) {
      continue;
    }
    if (!isStackId(trimmed)) {
      throw new Error(
        `Unknown stack "${trimmed}". Valid stacks: ${STACK_ORDER.join(", ")}`,
      );
    }
    visit(trimmed);
  }

  return STACK_ORDER.filter((id) => selected.has(id));
}
