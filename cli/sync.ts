import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import {
  type AgentTarget,
  DEFAULT_AGENTS,
  type RuleDocRef,
  STACKS,
  type StackId,
  TS_LINTER_TEMPLATES,
  type TsLinter,
  parseAgents,
  resolveStacks,
} from "./stacks.ts";

export const MANIFEST_FILENAME = ".rules.json";
const AGENTS_FILENAME = "AGENTS.md";
const MANAGED_START = "<!-- drktgh/rules:start -->";
const MANAGED_END = "<!-- drktgh/rules:end -->";

export interface RulesManifest {
  readonly schemaVersion: 1;
  readonly source: "drktgh/rules";
  readonly stacks: readonly StackId[];
  readonly tsLinter?: TsLinter;
  readonly agents: readonly AgentTarget[];
  readonly hooks: boolean;
  readonly ci: boolean;
  readonly github: boolean;
  readonly templates: boolean;
  readonly files: readonly string[];
}

export interface SyncOptions {
  readonly repoRoot: string;
  readonly targetDir: string;
  readonly stacks: readonly string[];
  readonly tsLinter?: TsLinter;
  readonly agents?: readonly AgentTarget[];
  readonly hooks: boolean;
  readonly ci: boolean;
  readonly github: boolean;
  readonly templates: boolean;
  readonly force: boolean;
  readonly forceTemplates?: boolean;
  readonly dryRun: boolean;
}

const GITHUB_MANAGED_FILES: readonly {
  readonly source: string;
  readonly target: string;
}[] = [
  { source: "templates/github/CONTRIBUTING.md", target: "CONTRIBUTING.md" },
  { source: "templates/github/SECURITY.md", target: "SECURITY.md" },
  {
    source: "templates/github/CODE_OF_CONDUCT.md",
    target: "CODE_OF_CONDUCT.md",
  },
  {
    source: "templates/github/PULL_REQUEST_TEMPLATE.md",
    target: ".github/PULL_REQUEST_TEMPLATE.md",
  },
  {
    source: "templates/github/ISSUE_TEMPLATE/bug_report.yml",
    target: ".github/ISSUE_TEMPLATE/bug_report.yml",
  },
  {
    source: "templates/github/ISSUE_TEMPLATE/feature_request.yml",
    target: ".github/ISSUE_TEMPLATE/feature_request.yml",
  },
  {
    source: "templates/github/ISSUE_TEMPLATE/task.yml",
    target: ".github/ISSUE_TEMPLATE/task.yml",
  },
  {
    source: "templates/github/ISSUE_TEMPLATE/config.yml",
    target: ".github/ISSUE_TEMPLATE/config.yml",
  },
  { source: "templates/github/CODEOWNERS", target: ".github/CODEOWNERS" },
  { source: "templates/github/release.yml", target: ".github/release.yml" },
  { source: "templates/github/SUPPORT.md", target: ".github/SUPPORT.md" },
];

const CI_MANAGED_WORKFLOWS: readonly {
  readonly source: string;
  readonly target: string;
}[] = [
  {
    source: "templates/github/workflows/rules-governance.yml",
    target: ".github/workflows/rules-governance.yml",
  },
  {
    source: "templates/github/workflows/release.yml",
    target: ".github/workflows/release.yml",
  },
];

export interface PlannedWrite {
  readonly targetRelPath: string;
  readonly sourceRelPath?: string;
  readonly action: "create" | "update" | "unchanged" | "skip-existing";
}

export interface SyncResult {
  readonly manifest: RulesManifest;
  readonly operations: readonly PlannedWrite[];
  readonly removedFiles: readonly string[];
  readonly configuredGitHooksPath: boolean;
}

export type FileStatus = "up-to-date" | "modified" | "missing" | "generated";

export interface StatusEntry {
  readonly file: string;
  readonly status: FileStatus;
}

export interface StatusResult {
  readonly manifest: RulesManifest;
  readonly entries: readonly StatusEntry[];
}

function hasPackageDependency(
  pkgObj: Record<string, unknown>,
  depName: string,
): boolean {
  for (const section of ["dependencies", "devDependencies", "peerDependencies"]) {
    const group = pkgObj[section];
    if (
      typeof group === "object" &&
      group !== null &&
      !Array.isArray(group) &&
      Object.hasOwn(group, depName)
    ) {
      return true;
    }
  }
  return false;
}

function packageJsonHasEffect(packageJsonPath: string): boolean {
  try {
    const raw = fs.readFileSync(packageJsonPath, "utf8");
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return false;
    }
    return hasPackageDependency(parsed as Record<string, unknown>, "effect");
  } catch {
    return false;
  }
}

/**
 * Inspects a repository root for language/framework manifests and resolves the
 * corresponding `drktgh/rules` stacks (falling back to `["core"]`).
 */
export function detectStacks(targetDir: string): readonly StackId[] {
  const detected: StackId[] = [];
  const pkgPath = path.join(targetDir, "package.json");
  if (fs.existsSync(pkgPath)) {
    detected.push(packageJsonHasEffect(pkgPath) ? "effect" : "ts");
  } else if (fs.existsSync(path.join(targetDir, "tsconfig.json"))) {
    detected.push("ts");
  }

  if (fs.existsSync(path.join(targetDir, "go.mod"))) {
    detected.push("go");
  }
  if (fs.existsSync(path.join(targetDir, "Cargo.toml"))) {
    detected.push("rust");
  }

  return resolveStacks(detected.length > 0 ? detected : ["core"]);
}

export function readManifestIfExists(targetDir: string): RulesManifest | undefined {
  const manifestPath = path.join(targetDir, MANIFEST_FILENAME);
  if (!fs.existsSync(manifestPath)) {
    return undefined;
  }
  const raw = fs.readFileSync(manifestPath, "utf8");
  const parsed: unknown = JSON.parse(raw);
  if (typeof parsed !== "object" || parsed === null) {
    throw new Error(`Invalid manifest in ${manifestPath}`);
  }
  const obj = parsed as Record<string, unknown>;
  const rawStacks = Array.isArray(obj["stacks"]) ? obj["stacks"] : [];
  const stackNames = rawStacks.filter(
    (item): item is string => typeof item === "string",
  );
  const rawFiles = Array.isArray(obj["files"]) ? obj["files"] : [];
  const files = rawFiles.filter(
    (item): item is string => typeof item === "string",
  );

  const rawTsLinter = obj["tsLinter"];
  const tsLinter: TsLinter | undefined =
    rawTsLinter === "oxlint" || rawTsLinter === "biome"
      ? rawTsLinter
      : undefined;

  const rawAgents = obj["agents"];
  const agents: readonly AgentTarget[] = Array.isArray(rawAgents)
    ? parseAgents(
        rawAgents.filter((a): a is string => typeof a === "string").join(","),
      )
    : DEFAULT_AGENTS;

  return {
    schemaVersion: 1,
    source: "drktgh/rules",
    stacks: resolveStacks(stackNames),
    ...(tsLinter !== undefined ? { tsLinter } : {}),
    agents,
    hooks: typeof obj["hooks"] === "boolean" ? obj["hooks"] : true,
    ci: typeof obj["ci"] === "boolean" ? obj["ci"] : true,
    github: typeof obj["github"] === "boolean" ? obj["github"] : true,
    templates: typeof obj["templates"] === "boolean" ? obj["templates"] : false,
    files,
  };
}

export function loadTargetManifest(targetDir: string): RulesManifest {
  const manifest = readManifestIfExists(targetDir);
  if (manifest === undefined) {
    throw new Error(
      `No ${MANIFEST_FILENAME} found in ${targetDir}. Run "rules init" first.`,
    );
  }
  return manifest;
}

function buildAgentsManagedBlock(
  stacks: readonly StackId[],
  ruleDocs: readonly RuleDocRef[],
  hasAstGrep: boolean,
  hasButSkill: boolean,
  tsLinter: TsLinter | undefined,
  agents: readonly AgentTarget[],
): string {
  const lines: string[] = [
    MANAGED_START,
    "## Engineering Standards (`drktgh/rules`)",
    "",
    `Active stacks: \`${stacks.join("`, `")}\``,
  ];

  if (tsLinter !== undefined) {
    lines.push(
      `TypeScript linter & formatter: \`${tsLinter === "oxlint" ? "oxlint + oxfmt" : "biome"}\``,
    );
  }

  if (agents.length > 0) {
    lines.push(`Agent adapters: \`${agents.join("`, `")}\``);
  }

  lines.push("", "Follow the rules in the synced files below:", "");

  for (const doc of ruleDocs) {
    lines.push(`- [${doc.title}](${doc.target}): ${doc.summary}`);
  }

  if (hasButSkill) {
    lines.push(
      "- [GitButler CLI Skill](.rules/core/git-butler-skill/SKILL.md): Complete `but` CLI command, ID, and workflow reference.",
    );
  }

  if (agents.length > 0) {
    lines.push(
      "- Progressive-disclosure skills are available under `.agents/skills/`.",
    );
  }

  if (hasAstGrep) {
    lines.push(
      "",
      "Run static AST checks before committing: `ast-grep scan --error`.",
    );
  }

  lines.push(
    "",
    "### Updating & Verifying Standards",
    "",
    "- Managed files listed in `.rules.json` are overwritten on sync; keep repo-specific notes outside the `drktgh/rules` markers in `AGENTS.md` and customize `.github/workflows/ci.yml` freely.",
    "- Pull upstream rule updates: `bunx github:drktgh/rules sync`",
    "- Verify local & GitHub governance health: `bunx github:drktgh/rules doctor`",
    "",
    "### External Contributors & AI Attribution",
    "",
    "- Enable local hooks (`git config core.hooksPath .githooks`) and verify `ast-grep scan --error` before opening a PR.",
    "- Fork contributors without `but` installed may use standard `git` locally, provided branch names (`<type>/<slug>`) and Conventional Commits match repository standards.",
    "- Repository owners and maintainers do **not** add `Generated-by:`, `Assisted-by:`, or PR AI disclosure sections on their commits or PRs; non-owner, non-maintainer contributors (and agents on their behalf) MUST disclose AI assistance via `Generated-by:` or `Assisted-by: <Tool (Model)>` commit trailers (never `Co-authored-by:` for AI tools) and the PR template checklist.",
    MANAGED_END,
  );
  return lines.join("\n");
}

function renderAgentsFile(
  existingContent: string | undefined,
  managedBlock: string,
): string {
  if (existingContent === undefined) {
    return `# Agent Instructions\n\n${managedBlock}\n`;
  }

  const startIdx = existingContent.indexOf(MANAGED_START);
  const endIdx = existingContent.indexOf(MANAGED_END);

  if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
    const before = existingContent.slice(0, startIdx);
    const after = existingContent.slice(endIdx + MANAGED_END.length);
    return `${before}${managedBlock}${after}`;
  }

  const trimmed = existingContent.trimEnd();
  return trimmed.length === 0
    ? `${managedBlock}\n`
    : `${trimmed}\n\n${managedBlock}\n`;
}

function buildSgConfigContent(astDirs: readonly string[]): string {
  const lines = ["ruleDirs:"];
  for (const dir of astDirs) {
    lines.push(`  - .ast-grep/rules/${dir}`);
  }
  return `${lines.join("\n")}\n`;
}

/**
 * Generates a customizable starter `.github/workflows/ci.yml` calling matching
 * reusable language workflows (`reusable-ts.yml`, `reusable-go.yml`,
 * `reusable-rust.yml`) for the selected stacks, or `undefined` when only `core`
 * is active.
 */
export function buildStarterCiWorkflow(
  stacks: readonly StackId[],
  tsLinter?: TsLinter,
): string | undefined {
  const hasTs = stacks.includes("ts") || stacks.includes("effect");
  const hasGo = stacks.includes("go");
  const hasRust = stacks.includes("rust");

  if (!hasTs && !hasGo && !hasRust) {
    return undefined;
  }

  const lines: string[] = [
    "name: CI",
    "",
    "on:",
    "  pull_request:",
    "  push:",
    "    branches:",
    "      - main",
    "",
    "permissions:",
    "  contents: read",
    "",
    "concurrency:",
    "  group: ${{ github.workflow }}-${{ github.ref }}",
    "  cancel-in-progress: ${{ github.event_name == 'pull_request' }}",
    "",
    "jobs:",
  ];

  if (hasTs) {
    lines.push(
      "  ts:",
      "    uses: drktgh/rules/.github/workflows/reusable-ts.yml@main",
    );
    if (tsLinter === "biome") {
      lines.push(
        "    with:",
        "      ts_linter: biome",
      );
    }
  }

  if (hasGo) {
    lines.push(
      "  go:",
      "    uses: drktgh/rules/.github/workflows/reusable-go.yml@main",
    );
  }

  if (hasRust) {
    lines.push(
      "  rust:",
      "    uses: drktgh/rules/.github/workflows/reusable-rust.yml@main",
    );
  }

  return `${lines.join("\n")}\n`;
}

/**
 * Generates `.github/dependabot.yml` covering `github-actions` plus ecosystems
 * matching the selected stacks (`bun`, `gomod`, `cargo`).
 */
export function buildDependabotConfig(stacks: readonly StackId[]): string {
  const ecosystems: string[] = ["github-actions"];
  if (stacks.includes("ts") || stacks.includes("effect")) {
    ecosystems.push("bun");
  }
  if (stacks.includes("go")) {
    ecosystems.push("gomod");
  }
  if (stacks.includes("rust")) {
    ecosystems.push("cargo");
  }

  const lines = ["version: 2", "updates:"];
  for (const eco of ecosystems) {
    lines.push(
      `  - package-ecosystem: ${eco}`,
      "    directory: /",
      "    schedule:",
      "      interval: weekly",
      "    commit-message:",
      '      prefix: "chore(deps)"',
    );
  }
  return `${lines.join("\n")}\n`;
}

function writeTextFile(
  targetDir: string,
  relPath: string,
  content: string,
  options: {
    readonly dryRun: boolean;
    readonly mode?: number;
    readonly sourceRelPath?: string;
    readonly skipIfExists?: boolean;
  },
): PlannedWrite {
  const absPath = path.join(targetDir, relPath);
  const exists = fs.existsSync(absPath);

  if (exists && options.skipIfExists === true) {
    return options.sourceRelPath !== undefined
      ? {
          targetRelPath: relPath,
          sourceRelPath: options.sourceRelPath,
          action: "skip-existing",
        }
      : {
          targetRelPath: relPath,
          action: "skip-existing",
        };
  }

  const currentContent = exists ? fs.readFileSync(absPath, "utf8") : undefined;
  const action: PlannedWrite["action"] =
    currentContent === undefined
      ? "create"
      : currentContent === content
        ? "unchanged"
        : "update";

  if (!options.dryRun && action !== "unchanged") {
    fs.mkdirSync(path.dirname(absPath), { recursive: true });
    fs.writeFileSync(absPath, content, "utf8");
    if (options.mode !== undefined) {
      fs.chmodSync(absPath, options.mode);
    }
  } else if (!options.dryRun && options.mode !== undefined && exists) {
    fs.chmodSync(absPath, options.mode);
  }

  return options.sourceRelPath !== undefined
    ? {
        targetRelPath: relPath,
        sourceRelPath: options.sourceRelPath,
        action,
      }
    : {
        targetRelPath: relPath,
        action,
      };
}

function removeEmptyParentDirs(startDir: string, stopDir: string): void {
  const normalizedStop = path.resolve(stopDir);
  let current = path.resolve(startDir);
  while (
    current !== normalizedStop &&
    current.startsWith(`${normalizedStop}${path.sep}`)
  ) {
    if (!fs.existsSync(current)) {
      break;
    }
    const entries = fs.readdirSync(current);
    if (entries.length > 0) {
      break;
    }
    fs.rmdirSync(current);
    current = path.dirname(current);
  }
}

function listFilesRecursive(dirPath: string): readonly string[] {
  const collected: string[] = [];
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    const absEntry = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      for (const nested of listFilesRecursive(absEntry)) {
        collected.push(path.posix.join(entry.name, nested));
      }
    } else if (entry.isFile()) {
      collected.push(entry.name);
    }
  }
  return collected;
}

/**
 * Syncs selected engineering standards, AST rules, hooks, CI workflow, and
 * `AGENTS.md` managed block into `targetDir`.
 */
export function syncTarget(options: SyncOptions): SyncResult {
  const resolvedStacks = resolveStacks(options.stacks);
  const previousManifest = readManifestIfExists(options.targetDir);
  const effectiveTsLinter: TsLinter | undefined = resolvedStacks.includes("ts")
    ? (options.tsLinter ?? previousManifest?.tsLinter ?? "oxlint")
    : undefined;
  const effectiveAgents: readonly AgentTarget[] =
    options.agents ?? previousManifest?.agents ?? DEFAULT_AGENTS;

  const operations: PlannedWrite[] = [];
  const managedFiles: string[] = [];
  const ruleDocs: RuleDocRef[] = [];
  const astDirs: string[] = [];
  let hasButSkill = false;

  for (const stackId of resolvedStacks) {
    const stack = STACKS[stackId];

    for (const doc of stack.ruleDocs) {
      ruleDocs.push(doc);
      const srcPath = path.join(options.repoRoot, doc.source);
      const content = fs.readFileSync(srcPath, "utf8");
      operations.push(
        writeTextFile(options.targetDir, doc.target, content, {
          dryRun: options.dryRun,
          sourceRelPath: doc.source,
        }),
      );
      managedFiles.push(doc.target);
    }

    if (stack.ruleDirs !== undefined) {
      for (const ruleDir of stack.ruleDirs) {
        const srcRoot = path.join(options.repoRoot, "rules", ruleDir);
        if (!fs.existsSync(srcRoot)) {
          continue;
        }
        for (const relFile of listFilesRecursive(srcRoot)) {
          const srcRel = path.posix.join("rules", ruleDir, relFile);
          const dstRel = path.posix.join(".rules", ruleDir, relFile);
          if (dstRel === ".rules/core/git-butler-skill/SKILL.md") {
            hasButSkill = true;
          }
          const content = fs.readFileSync(
            path.join(options.repoRoot, srcRel),
            "utf8",
          );
          operations.push(
            writeTextFile(options.targetDir, dstRel, content, {
              dryRun: options.dryRun,
              sourceRelPath: srcRel,
            }),
          );
          managedFiles.push(dstRel);
        }
      }
    }

    if (stack.astGrepDir !== undefined) {
      astDirs.push(stack.astGrepDir);
      const srcDir = path.join(
        options.repoRoot,
        "ast-grep",
        "rules",
        stack.astGrepDir,
      );
      const entries = fs
        .readdirSync(srcDir)
        .filter((name) => name.endsWith(".yml") || name.endsWith(".yaml"))
        .sort();

      for (const fileName of entries) {
        const srcRel = path.posix.join(
          "ast-grep",
          "rules",
          stack.astGrepDir,
          fileName,
        );
        const dstRel = path.posix.join(
          ".ast-grep",
          "rules",
          stack.astGrepDir,
          fileName,
        );
        const content = fs.readFileSync(
          path.join(options.repoRoot, srcRel),
          "utf8",
        );
        operations.push(
          writeTextFile(options.targetDir, dstRel, content, {
            dryRun: options.dryRun,
            sourceRelPath: srcRel,
          }),
        );
        managedFiles.push(dstRel);
      }
    }

    if (options.templates) {
      const templatesToCopy =
        stackId === "ts" && effectiveTsLinter !== undefined
          ? [...stack.templates, ...TS_LINTER_TEMPLATES[effectiveTsLinter]]
          : stack.templates;
      for (const tpl of templatesToCopy) {
        const content = fs.readFileSync(
          path.join(options.repoRoot, tpl.source),
          "utf8",
        );
        operations.push(
          writeTextFile(options.targetDir, tpl.target, content, {
            dryRun: options.dryRun,
            sourceRelPath: tpl.source,
            skipIfExists: !(options.forceTemplates ?? options.force),
          }),
        );
      }
    }
  }

  if (astDirs.length > 0) {
    const sgContent = buildSgConfigContent(astDirs);
    operations.push(
      writeTextFile(options.targetDir, "sgconfig.yml", sgContent, {
        dryRun: options.dryRun,
      }),
    );
    managedFiles.push("sgconfig.yml");
  }

  if (options.hooks) {
    for (const hookName of ["commit-msg", "pre-commit"] as const) {
      const srcRel = `.githooks/${hookName}`;
      const content = fs.readFileSync(
        path.join(options.repoRoot, srcRel),
        "utf8",
      );
      operations.push(
        writeTextFile(options.targetDir, srcRel, content, {
          dryRun: options.dryRun,
          mode: 0o755,
          sourceRelPath: srcRel,
        }),
      );
      managedFiles.push(srcRel);
    }
  }

  if (options.ci) {
    for (const wf of CI_MANAGED_WORKFLOWS) {
      const content = fs.readFileSync(
        path.join(options.repoRoot, wf.source),
        "utf8",
      );
      operations.push(
        writeTextFile(options.targetDir, wf.target, content, {
          dryRun: options.dryRun,
          sourceRelPath: wf.source,
        }),
      );
      managedFiles.push(wf.target);
    }

    const starterCi = buildStarterCiWorkflow(resolvedStacks, effectiveTsLinter);
    if (starterCi !== undefined) {
      operations.push(
        writeTextFile(options.targetDir, ".github/workflows/ci.yml", starterCi, {
          dryRun: options.dryRun,
          skipIfExists: !options.force,
        }),
      );
    }
  }

  if (options.github) {
    for (const ghFile of GITHUB_MANAGED_FILES) {
      const content = fs.readFileSync(
        path.join(options.repoRoot, ghFile.source),
        "utf8",
      );
      operations.push(
        writeTextFile(options.targetDir, ghFile.target, content, {
          dryRun: options.dryRun,
          sourceRelPath: ghFile.source,
        }),
      );
      managedFiles.push(ghFile.target);
    }

    const dependabotRel = ".github/dependabot.yml";
    operations.push(
      writeTextFile(
        options.targetDir,
        dependabotRel,
        buildDependabotConfig(resolvedStacks),
        { dryRun: options.dryRun },
      ),
    );
    managedFiles.push(dependabotRel);
  }

  if (effectiveAgents.length > 0) {
    for (const hookFile of ["policy.ts", "guard.ts"] as const) {
      const srcRel = `agents/hooks/${hookFile}`;
      const dstRel = `.rules/hooks/${hookFile}`;
      const content = fs.readFileSync(
        path.join(options.repoRoot, srcRel),
        "utf8",
      );
      operations.push(
        writeTextFile(options.targetDir, dstRel, content, {
          dryRun: options.dryRun,
          mode: hookFile === "guard.ts" ? 0o755 : 0o644,
          sourceRelPath: srcRel,
        }),
      );
      managedFiles.push(dstRel);
    }

    const butSkillRoot = path.join(
      options.repoRoot,
      "rules",
      "core",
      "git-butler-skill",
    );
    if (fs.existsSync(butSkillRoot)) {
      for (const relFile of listFilesRecursive(butSkillRoot)) {
        const srcRel = path.posix.join(
          "rules",
          "core",
          "git-butler-skill",
          relFile,
        );
        const dstRel = path.posix.join(".agents", "skills", "gitbutler", relFile);
        const content = fs.readFileSync(
          path.join(options.repoRoot, srcRel),
          "utf8",
        );
        operations.push(
          writeTextFile(options.targetDir, dstRel, content, {
            dryRun: options.dryRun,
            sourceRelPath: srcRel,
          }),
        );
        managedFiles.push(dstRel);
      }
    }

    for (const stackId of resolvedStacks) {
      const stack = STACKS[stackId];
      if (stack.skillDirs === undefined) {
        continue;
      }
      for (const skillName of stack.skillDirs) {
        const skillRoot = path.join(options.repoRoot, "skills", skillName);
        if (!fs.existsSync(skillRoot)) {
          continue;
        }
        for (const relFile of listFilesRecursive(skillRoot)) {
          const srcRel = path.posix.join("skills", skillName, relFile);
          const dstRel = path.posix.join(".agents", "skills", skillName, relFile);
          const content = fs.readFileSync(
            path.join(options.repoRoot, srcRel),
            "utf8",
          );
          operations.push(
            writeTextFile(options.targetDir, dstRel, content, {
              dryRun: options.dryRun,
              sourceRelPath: srcRel,
            }),
          );
          managedFiles.push(dstRel);
        }
      }
    }

    if (effectiveAgents.includes("antigravity")) {
      const srcRel = "templates/agents/antigravity/hooks.json";
      const dstRel = ".agents/hooks.json";
      const content = fs.readFileSync(
        path.join(options.repoRoot, srcRel),
        "utf8",
      );
      operations.push(
        writeTextFile(options.targetDir, dstRel, content, {
          dryRun: options.dryRun,
          sourceRelPath: srcRel,
        }),
      );
      managedFiles.push(dstRel);
    }

    if (effectiveAgents.includes("claude")) {
      const settingsSrc = "templates/agents/claude/settings.json";
      const settingsDst = ".claude/settings.json";
      operations.push(
        writeTextFile(
          options.targetDir,
          settingsDst,
          fs.readFileSync(path.join(options.repoRoot, settingsSrc), "utf8"),
          { dryRun: options.dryRun, sourceRelPath: settingsSrc },
        ),
      );
      managedFiles.push(settingsDst);

      const claudeMdSrc = "templates/agents/claude/CLAUDE.md";
      operations.push(
        writeTextFile(
          options.targetDir,
          "CLAUDE.md",
          fs.readFileSync(path.join(options.repoRoot, claudeMdSrc), "utf8"),
          {
            dryRun: options.dryRun,
            sourceRelPath: claudeMdSrc,
            skipIfExists: !options.force,
          },
        ),
      );
    }

    if (effectiveAgents.includes("opencode")) {
      const srcRel = "templates/agents/opencode/drktgh-rules.ts";
      const dstRel = ".opencode/plugins/drktgh-rules.ts";
      operations.push(
        writeTextFile(
          options.targetDir,
          dstRel,
          fs.readFileSync(path.join(options.repoRoot, srcRel), "utf8"),
          { dryRun: options.dryRun, sourceRelPath: srcRel },
        ),
      );
      managedFiles.push(dstRel);
    }

    if (effectiveAgents.includes("pi")) {
      const srcRel = "templates/agents/pi/drktgh-rules.ts";
      const dstRel = ".pi/extensions/drktgh-rules.ts";
      operations.push(
        writeTextFile(
          options.targetDir,
          dstRel,
          fs.readFileSync(path.join(options.repoRoot, srcRel), "utf8"),
          { dryRun: options.dryRun, sourceRelPath: srcRel },
        ),
      );
      managedFiles.push(dstRel);
    }
  }

  const agentsPath = path.join(options.targetDir, AGENTS_FILENAME);
  const existingAgents = fs.existsSync(agentsPath)
    ? fs.readFileSync(agentsPath, "utf8")
    : undefined;
  const managedBlock = buildAgentsManagedBlock(
    resolvedStacks,
    ruleDocs,
    astDirs.length > 0,
    hasButSkill,
    effectiveTsLinter,
    effectiveAgents,
  );
  const renderedAgents = renderAgentsFile(existingAgents, managedBlock);
  operations.push(
    writeTextFile(options.targetDir, AGENTS_FILENAME, renderedAgents, {
      dryRun: options.dryRun,
    }),
  );

  const uniqueManagedFiles = [...new Set(managedFiles)].sort();
  const nextSet = new Set(uniqueManagedFiles);
  const removedFiles: string[] = [];

  if (previousManifest !== undefined) {
    for (const prevFile of previousManifest.files) {
      if (!nextSet.has(prevFile)) {
        removedFiles.push(prevFile);
        if (!options.dryRun) {
          const absPrev = path.join(options.targetDir, prevFile);
          if (fs.existsSync(absPrev)) {
            fs.unlinkSync(absPrev);
            removeEmptyParentDirs(path.dirname(absPrev), options.targetDir);
          }
        }
      }
    }
  }

  const manifest: RulesManifest = {
    schemaVersion: 1,
    source: "drktgh/rules",
    stacks: resolvedStacks,
    ...(effectiveTsLinter !== undefined ? { tsLinter: effectiveTsLinter } : {}),
    agents: effectiveAgents,
    hooks: options.hooks,
    ci: options.ci,
    github: options.github,
    templates: options.templates,
    files: uniqueManagedFiles,
  };

  if (!options.dryRun) {
    fs.mkdirSync(options.targetDir, { recursive: true });
    fs.writeFileSync(
      path.join(options.targetDir, MANIFEST_FILENAME),
      `${JSON.stringify(manifest, null, 2)}\n`,
      "utf8",
    );
  }

  let configuredGitHooksPath = false;
  if (
    options.hooks &&
    !options.dryRun &&
    fs.existsSync(path.join(options.targetDir, ".git"))
  ) {
    const res = spawnSync(
      "git",
      ["-C", options.targetDir, "config", "core.hooksPath", ".githooks"],
      { encoding: "utf8" },
    );
    configuredGitHooksPath = res.status === 0;
  }

  return {
    manifest,
    operations,
    removedFiles,
    configuredGitHooksPath,
  };
}

function resolveSourceRelForManagedFile(targetRel: string): string | undefined {
  if (targetRel.startsWith(".rules/hooks/")) {
    return `agents/hooks/${targetRel.slice(".rules/hooks/".length)}`;
  }
  if (targetRel.startsWith(".rules/")) {
    return `rules/${targetRel.slice(".rules/".length)}`;
  }
  if (targetRel.startsWith(".agents/skills/gitbutler/")) {
    return `rules/core/git-butler-skill/${targetRel.slice(".agents/skills/gitbutler/".length)}`;
  }
  if (targetRel.startsWith(".agents/skills/")) {
    return `skills/${targetRel.slice(".agents/skills/".length)}`;
  }
  if (targetRel === ".agents/hooks.json") {
    return "templates/agents/antigravity/hooks.json";
  }
  if (targetRel === ".claude/settings.json") {
    return "templates/agents/claude/settings.json";
  }
  if (targetRel === ".opencode/plugins/drktgh-rules.ts") {
    return "templates/agents/opencode/drktgh-rules.ts";
  }
  if (targetRel === ".pi/extensions/drktgh-rules.ts") {
    return "templates/agents/pi/drktgh-rules.ts";
  }
  if (targetRel.startsWith(".ast-grep/rules/")) {
    return `ast-grep/rules/${targetRel.slice(".ast-grep/rules/".length)}`;
  }
  if (targetRel.startsWith(".githooks/")) {
    return targetRel;
  }
  for (const wf of CI_MANAGED_WORKFLOWS) {
    if (wf.target === targetRel) {
      return wf.source;
    }
  }
  for (const ghFile of GITHUB_MANAGED_FILES) {
    if (ghFile.target === targetRel) {
      return ghFile.source;
    }
  }
  return undefined;
}

/**
 * Compares managed files recorded in `.rules.json` against the source files in
 * `repoRoot` and reports drift or missing files.
 */
export function checkStatus(
  targetDir: string,
  repoRoot: string,
): StatusResult {
  const manifest = loadTargetManifest(targetDir);
  const entries: StatusEntry[] = [];

  for (const relFile of manifest.files) {
    const absTarget = path.join(targetDir, relFile);
    if (!fs.existsSync(absTarget)) {
      entries.push({ file: relFile, status: "missing" });
      continue;
    }

    const sourceRel = resolveSourceRelForManagedFile(relFile);
    if (sourceRel === undefined) {
      entries.push({ file: relFile, status: "generated" });
      continue;
    }

    const absSource = path.join(repoRoot, sourceRel);
    if (!fs.existsSync(absSource)) {
      entries.push({ file: relFile, status: "modified" });
      continue;
    }

    const targetContent = fs.readFileSync(absTarget, "utf8");
    const sourceContent = fs.readFileSync(absSource, "utf8");
    entries.push({
      file: relFile,
      status: targetContent === sourceContent ? "up-to-date" : "modified",
    });
  }

  return { manifest, entries };
}
