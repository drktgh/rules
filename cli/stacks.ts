export type StackId = "core" | "ts" | "effect" | "go" | "rust";

export interface TemplateMapping {
  readonly source: string;
  readonly target: string;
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
    ],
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
    description: "Bun-first strict TypeScript rules, Biome config, and AST checks",
    dependsOn: ["core"],
    ruleDocs: [
      {
        source: "rules/typescript/rules.md",
        target: ".rules/typescript/rules.md",
        title: "TypeScript Rules",
        summary: "Bun-first, strict compiler flags, no `any`, no `!`, no `console.log`.",
      },
    ],
    astGrepDir: "typescript",
    templates: [
      {
        source: "templates/typescript/biome.json",
        target: "biome.json",
      },
    ],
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
