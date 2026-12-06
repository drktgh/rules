#!/usr/bin/env bun
import path from "node:path";
import { createInterface } from "node:readline/promises";
import { formatDoctorReport, runDoctor } from "./doctor.ts";
import { applyGitHubGovernance } from "./github.ts";
import { formatSlopMarkdown, runLocalSlopCheck } from "./slop.ts";
import {
  AGENT_ORDER,
  type AgentTarget,
  STACKS,
  STACK_ORDER,
  type StackId,
  type TsLinter,
  parseAgents,
  parseAgentsChoice,
  parseLinterChoice,
  parseTsLinter,
  resolveStacks,
} from "./stacks.ts";
import {
  checkStatus,
  detectStacks,
  loadTargetManifest,
  syncTarget,
} from "./sync.ts";

function writeOut(line: string): void {
  process.stdout.write(`${line}\n`);
}

function writeErr(line: string): void {
  process.stderr.write(`${line}\n`);
}

function printHelp(): void {
  writeOut(`drktgh/rules sync CLI

Usage:
  rules list
  rules init [--stacks <csv>] [--target <dir>] [--ts-linter <oxlint|biome>] [--agents <csv>] [--no-agents] [--no-hooks] [--no-ci] [--no-github] [--templates] [--force] [--yes] [--dry-run]
  rules sync [--target <dir>] [--ts-linter <oxlint|biome>] [--agents <csv>] [--force] [--dry-run]
  rules status [--target <dir>]
  rules doctor [--target <dir>] [--github] [--repo <owner/name>] [--json]
  rules github apply [--repo <owner/name>] [--checks <csv>] [--dry-run]
  rules slop check [--base <ref>] [--pr-body <file>] [--author <login>] [--author-association <ROLE>] [--labels <csv>] [--json] [--markdown]
  rules --help

Commands:
  list          List available rule stacks
  init          Initialize rules, ast-grep configs, hooks, GitHub files, and CI
  sync          Re-sync a target repo using its existing .rules.json manifest
  status        Check whether managed files in target match drktgh/rules
  doctor        Verify local hooks, sync parity, ast-grep, and optional GitHub drift
  github apply  Apply standard GitHub settings, security, labels, and rulesets via gh
  slop check    Run deterministic PR quality and slop heuristics against a base ref

Options:
  --stacks <csv>          Comma-separated stacks (auto-detected from package.json, go.mod, Cargo.toml when omitted)
  --target <dir>          Target repository directory (default: current directory)
  --ts-linter <linter>    TypeScript linter & formatter: oxlint (default) or biome
  --agents <csv>          Agent adapters: antigravity,claude,codex,opencode,pi, all, or none
  --no-agents             Skip syncing agent hooks, skills, and adapter configs
  --repo <slug>                   GitHub repository (<owner/name>) for "github apply" or "doctor --github"
  --github                        Include read-only GitHub governance drift audit in "rules doctor"
  --checks <csv>                  Required status check names for "protect-main" ruleset
  --base <ref>                    Base git ref for "slop check" (default: origin/main)
  --pr-body <file>                Path to PR description markdown for "slop check"
  --pr-title <title>              PR title for "slop check"
  --author <login>                PR author login for "slop check"
  --author-association <ROLE>     GitHub author_association (OWNER, MEMBER, CONTRIBUTOR, etc.)
  --labels <csv>                  Comma-separated PR labels for "slop check"
  --json                          Output JSON for "doctor" or "slop check"
  --markdown                      Output Markdown summary for "slop check"
  --no-hooks              Skip syncing .githooks/ and configuring core.hooksPath
  --no-ci                 Skip syncing .github/workflows/{rules-governance,release}.yml
  --no-github             Skip syncing community files (CONTRIBUTING, SECURITY, .github/*)
  --templates             Also copy stack & repo starter configs (.oxlintrc.json / biome.json, etc.)
  --force                 Overwrite existing template files when --templates is set
  -y, --yes               Accept defaults without interactive prompts
  --dry-run               Print planned operations without writing files or calling mutations
  -h, --help              Show this help message`);
}

interface ParsedArgs {
  readonly command: string;
  readonly subcommand?: string;
  readonly stacksCsv?: string;
  readonly tsLinter?: TsLinter;
  readonly agents?: readonly AgentTarget[];
  readonly repo?: string;
  readonly checksCsv?: string;
  readonly baseRef: string;
  readonly prBodyPath?: string;
  readonly prTitle?: string;
  readonly author?: string;
  readonly authorAssociation?: string;
  readonly labelsCsv?: string;
  readonly json: boolean;
  readonly markdown: boolean;
  readonly targetDir: string;
  readonly hooks?: boolean;
  readonly ci?: boolean;
  readonly github?: boolean;
  readonly githubAudit: boolean;
  readonly templates: boolean;
  readonly force: boolean;
  readonly yes: boolean;
  readonly dryRun: boolean;
  readonly help: boolean;
}

function parseCliArgs(argv: readonly string[]): ParsedArgs {
  let command = "";
  let subcommand: string | undefined;
  let stacksCsv: string | undefined;
  let tsLinter: TsLinter | undefined;
  let agents: readonly AgentTarget[] | undefined;
  let repo: string | undefined;
  let checksCsv: string | undefined;
  let baseRef = "origin/main";
  let prBodyPath: string | undefined;
  let prTitle: string | undefined;
  let author: string | undefined;
  let authorAssociation: string | undefined;
  let labelsCsv: string | undefined;
  let json = false;
  let markdown = false;
  let targetDir = process.cwd();
  let hooks: boolean | undefined;
  let ci: boolean | undefined;
  let github: boolean | undefined;
  let githubAudit = false;
  let templates = false;
  let force = false;
  let yes = false;
  let dryRun = false;
  let help = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === undefined) {
      continue;
    }

    if (arg === "-h" || arg === "--help") {
      help = true;
      continue;
    }
    if (arg === "-y" || arg === "--yes") {
      yes = true;
      continue;
    }
    if (arg === "--no-hooks") {
      hooks = false;
      continue;
    }
    if (arg === "--no-ci") {
      ci = false;
      continue;
    }
    if (arg === "--no-github") {
      github = false;
      continue;
    }
    if (arg === "--github") {
      githubAudit = true;
      continue;
    }
    if (arg === "--no-agents") {
      agents = [];
      continue;
    }
    if (arg === "--templates") {
      templates = true;
      continue;
    }
    if (arg === "--force") {
      force = true;
      continue;
    }
    if (arg === "--dry-run") {
      dryRun = true;
      continue;
    }
    if (arg === "--json") {
      json = true;
      continue;
    }
    if (arg === "--markdown") {
      markdown = true;
      continue;
    }
    if (arg === "--stacks") {
      const next = argv[i + 1];
      if (next === undefined || next.startsWith("-")) {
        throw new Error("Missing value for --stacks");
      }
      stacksCsv = next;
      i += 1;
      continue;
    }
    if (arg === "--ts-linter") {
      const next = argv[i + 1];
      if (next === undefined || next.startsWith("-")) {
        throw new Error("Missing value for --ts-linter");
      }
      tsLinter = parseTsLinter(next);
      i += 1;
      continue;
    }
    if (arg === "--agents") {
      const next = argv[i + 1];
      if (next === undefined || next.startsWith("-")) {
        throw new Error("Missing value for --agents");
      }
      agents = parseAgents(next);
      i += 1;
      continue;
    }
    if (arg === "--repo") {
      const next = argv[i + 1];
      if (next === undefined || next.startsWith("-")) {
        throw new Error("Missing value for --repo");
      }
      repo = next;
      i += 1;
      continue;
    }
    if (arg === "--checks") {
      const next = argv[i + 1];
      if (next === undefined) {
        throw new Error("Missing value for --checks");
      }
      checksCsv = next;
      i += 1;
      continue;
    }
    if (arg === "--base") {
      const next = argv[i + 1];
      if (next === undefined) {
        throw new Error("Missing value for --base");
      }
      baseRef = next;
      i += 1;
      continue;
    }
    if (arg === "--pr-body") {
      const next = argv[i + 1];
      if (next === undefined || next.startsWith("-")) {
        throw new Error("Missing value for --pr-body");
      }
      prBodyPath = next;
      i += 1;
      continue;
    }
    if (arg === "--pr-title") {
      const next = argv[i + 1];
      if (next === undefined) {
        throw new Error("Missing value for --pr-title");
      }
      prTitle = next;
      i += 1;
      continue;
    }
    if (arg === "--author") {
      const next = argv[i + 1];
      if (next === undefined) {
        throw new Error("Missing value for --author");
      }
      author = next;
      i += 1;
      continue;
    }
    if (arg === "--author-association") {
      const next = argv[i + 1];
      if (next === undefined || next.startsWith("-")) {
        throw new Error("Missing value for --author-association");
      }
      authorAssociation = next;
      i += 1;
      continue;
    }
    if (arg === "--labels") {
      const next = argv[i + 1];
      if (next === undefined) {
        throw new Error("Missing value for --labels");
      }
      labelsCsv = next;
      i += 1;
      continue;
    }
    if (arg === "--target") {
      const next = argv[i + 1];
      if (next === undefined || next.startsWith("-")) {
        throw new Error("Missing value for --target");
      }
      targetDir = path.resolve(next);
      i += 1;
      continue;
    }
    if (!arg.startsWith("-") && command.length === 0) {
      command = arg;
      continue;
    }
    if (
      !arg.startsWith("-") &&
      (command === "github" || command === "slop") &&
      subcommand === undefined
    ) {
      subcommand = arg;
      continue;
    }
    throw new Error(`Unknown argument: ${arg}`);
  }

  return {
    command,
    baseRef,
    json,
    markdown,
    targetDir,
    ...(hooks !== undefined ? { hooks } : {}),
    ...(ci !== undefined ? { ci } : {}),
    ...(github !== undefined ? { github } : {}),
    githubAudit,
    templates,
    force,
    yes,
    dryRun,
    help,
    ...(subcommand !== undefined ? { subcommand } : {}),
    ...(stacksCsv !== undefined ? { stacksCsv } : {}),
    ...(tsLinter !== undefined ? { tsLinter } : {}),
    ...(agents !== undefined ? { agents } : {}),
    ...(repo !== undefined ? { repo } : {}),
    ...(checksCsv !== undefined ? { checksCsv } : {}),
    ...(prBodyPath !== undefined ? { prBodyPath } : {}),
    ...(prTitle !== undefined ? { prTitle } : {}),
    ...(author !== undefined ? { author } : {}),
    ...(authorAssociation !== undefined ? { authorAssociation } : {}),
    ...(labelsCsv !== undefined ? { labelsCsv } : {}),
  };
}

function runList(): void {
  writeOut("Available stacks:");
  for (const id of STACK_ORDER) {
    const def = STACKS[id];
    const deps =
      def.dependsOn.length > 0 ? ` (includes: ${def.dependsOn.join(", ")})` : "";
    writeOut(`  ${id.padEnd(8)} ${def.description}${deps}`);
  }
}

function printSyncSummary(
  result: ReturnType<typeof syncTarget>,
  dryRun: boolean,
): void {
  const prefix = dryRun ? "[dry-run] " : "";
  writeOut(
    `${prefix}Synced stacks: ${result.manifest.stacks.join(", ")}`,
  );
  for (const op of result.operations) {
    if (op.action !== "unchanged") {
      writeOut(`  ${op.action.padEnd(14)} ${op.targetRelPath}`);
    }
  }
  for (const removed of result.removedFiles) {
    writeOut(`  ${"remove".padEnd(14)} ${removed}`);
  }
  if (result.configuredGitHooksPath) {
    writeOut("  configured     git core.hooksPath -> .githooks");
  }
}

function printInitNextSteps(dryRun: boolean): void {
  if (dryRun) {
    return;
  }
  writeOut("");
  writeOut("Managed vs. Yours to edit:");
  writeOut(
    "  Managed (updated on sync): .rules/, .ast-grep/, .githooks/, .agents/, community files, rules-governance/release workflows",
  );
  writeOut(
    "  Yours to edit:             .github/workflows/ci.yml, AGENTS.md outside markers, starter configs",
  );
  writeOut("");
  writeOut("Next steps:");
  writeOut("  1. Verify local tools & hooks:  bunx github:drktgh/rules doctor");
  writeOut(
    "  2. Provision GitHub governance: bunx github:drktgh/rules github apply --repo <owner/name>",
  );
  writeOut("  3. Pull future rule updates:    bunx github:drktgh/rules sync");
}

function parseStacksPrompt(
  input: string,
  fallback: readonly StackId[],
): readonly StackId[] {
  const normalized = input.trim();
  if (normalized.length === 0) {
    return fallback;
  }
  const raw = normalized
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
  return resolveStacks(raw);
}

async function promptStacks(
  detected: readonly StackId[],
): Promise<readonly StackId[]> {
  writeOut(`Detected stacks: ${detected.join(", ")}`);
  const rl = createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  try {
    const answer = await rl.question(`Stacks [${detected.join(",")}]: `);
    return parseStacksPrompt(answer, detected);
  } finally {
    rl.close();
  }
}

async function promptTemplates(): Promise<boolean> {
  const rl = createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  try {
    const answer = await rl.question(
      "Copy starter configs (.oxlintrc/biome, release-please, etc.)? [y/N]: ",
    );
    const normalized = answer.trim().toLowerCase();
    return normalized === "y" || normalized === "yes";
  } finally {
    rl.close();
  }
}

async function promptTsLinter(): Promise<TsLinter> {
  writeOut("Select TypeScript linter & formatter:");
  writeOut("  1) oxlint + oxfmt (recommended default)");
  writeOut("  2) biome");
  const rl = createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  try {
    const answer = await rl.question("Choice [1]: ");
    return parseLinterChoice(answer);
  } finally {
    rl.close();
  }
}

async function promptAgents(): Promise<readonly AgentTarget[]> {
  writeOut(
    `Select AI agent adapters (${AGENT_ORDER.join(", ")}, all, or none):`,
  );
  const rl = createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  try {
    const answer = await rl.question(
      "Agents [antigravity,claude,codex]: ",
    );
    return parseAgentsChoice(answer);
  } finally {
    rl.close();
  }
}

async function main(): Promise<number> {
  const repoRoot = path.resolve(import.meta.dir, "..");
  const args = parseCliArgs(process.argv.slice(2));

  if (args.help || args.command.length === 0) {
    printHelp();
    return 0;
  }

  switch (args.command) {
    case "list": {
      runList();
      return 0;
    }
    case "init": {
      const isInteractive =
        !args.yes &&
        process.stdin.isTTY === true &&
        process.stdout.isTTY === true;
      let stacks: readonly StackId[];
      if (args.stacksCsv !== undefined) {
        stacks = resolveStacks(args.stacksCsv.split(","));
      } else {
        const detected = detectStacks(args.targetDir);
        if (isInteractive) {
          stacks = await promptStacks(detected);
        } else {
          stacks = detected;
          writeOut(`Detected stacks: ${detected.join(", ")}`);
        }
      }
      const shouldPromptLinter =
        stacks.includes("ts") &&
        args.tsLinter === undefined &&
        isInteractive;
      const tsLinter = shouldPromptLinter
        ? await promptTsLinter()
        : args.tsLinter;
      const shouldPromptAgents =
        args.agents === undefined && isInteractive;
      const agents = shouldPromptAgents
        ? await promptAgents()
        : args.agents;
      const templates = args.templates
        ? true
        : isInteractive
          ? await promptTemplates()
          : false;
      const result = syncTarget({
        repoRoot,
        targetDir: args.targetDir,
        stacks,
        ...(tsLinter !== undefined ? { tsLinter } : {}),
        ...(agents !== undefined ? { agents } : {}),
        hooks: args.hooks ?? true,
        ci: args.ci ?? true,
        github: args.github ?? true,
        templates,
        force: args.force,
        dryRun: args.dryRun,
      });
      printSyncSummary(result, args.dryRun);
      printInitNextSteps(args.dryRun);
      return 0;
    }
    case "sync": {
      const existing = loadTargetManifest(args.targetDir);
      const stacks =
        args.stacksCsv !== undefined
          ? args.stacksCsv.split(",")
          : existing.stacks;
      const tsLinter = args.tsLinter ?? existing.tsLinter;
      const agents = args.agents ?? existing.agents;
      const result = syncTarget({
        repoRoot,
        targetDir: args.targetDir,
        stacks,
        ...(tsLinter !== undefined ? { tsLinter } : {}),
        agents,
        hooks: args.hooks ?? existing.hooks,
        ci: args.ci ?? existing.ci,
        github: args.github ?? existing.github,
        templates: existing.templates || args.templates,
        force: args.force,
        forceTemplates: args.templates && args.force,
        dryRun: args.dryRun,
      });
      printSyncSummary(result, args.dryRun);
      return 0;
    }
    case "github": {
      if (args.subcommand !== "apply") {
        writeErr(
          `Unknown github subcommand: ${args.subcommand ?? "(missing)"}. Expected "apply".`,
        );
        return 1;
      }
      const requiredChecks =
        args.checksCsv !== undefined
          ? args.checksCsv
              .split(",")
              .map((s) => s.trim())
              .filter((s) => s.length > 0)
          : undefined;
      const result = applyGitHubGovernance({
        dryRun: args.dryRun,
        cwd: args.targetDir,
        ...(args.repo !== undefined ? { repo: args.repo } : {}),
        ...(requiredChecks !== undefined ? { requiredChecks } : {}),
      });
      const prefix = args.dryRun ? "[dry-run] " : "";
      writeOut(`${prefix}GitHub governance for ${result.repo}:`);
      for (const step of result.steps) {
        writeOut(`  ${step.status.padEnd(8)} ${step.description}`);
      }
      return 0;
    }
    case "slop": {
      if (args.subcommand !== "check") {
        writeErr(
          `Unknown slop subcommand: ${args.subcommand ?? "(missing)"}. Expected "check".`,
        );
        return 1;
      }
      const labels =
        args.labelsCsv !== undefined
          ? args.labelsCsv
              .split(",")
              .map((s) => s.trim())
              .filter((s) => s.length > 0)
          : [];
      const report = runLocalSlopCheck({
        cwd: args.targetDir,
        baseRef: args.baseRef,
        labels,
        ...(args.prTitle !== undefined ? { prTitle: args.prTitle } : {}),
        ...(args.prBodyPath !== undefined ? { prBodyPath: args.prBodyPath } : {}),
        ...(args.author !== undefined ? { author: args.author } : {}),
        ...(args.authorAssociation !== undefined
          ? { authorAssociation: args.authorAssociation }
          : {}),
      });
      if (args.json) {
        writeOut(JSON.stringify(report, null, 2));
      } else if (args.markdown) {
        process.stdout.write(formatSlopMarkdown(report));
      } else {
        writeOut(
          `Slop check: role=${report.role} score=${report.score} verdict=${report.verdict}`,
        );
        for (const f of report.findings) {
          writeOut(`  +${f.weight} ${f.id}: ${f.summary}`);
        }
      }
      return report.shouldFail ? 1 : 0;
    }
    case "doctor": {
      const report = runDoctor({
        repoRoot,
        targetDir: args.targetDir,
        github: args.githubAudit,
        ...(args.repo !== undefined ? { repo: args.repo } : {}),
      });
      if (args.json) {
        writeOut(JSON.stringify(report, null, 2));
      } else {
        process.stdout.write(formatDoctorReport(report));
      }
      return report.ok ? 0 : 1;
    }
    case "status": {
      const status = checkStatus(args.targetDir, repoRoot);
      writeOut(`Stacks: ${status.manifest.stacks.join(", ")}`);
      let hasDrift = false;
      for (const entry of status.entries) {
        if (entry.status === "modified" || entry.status === "missing") {
          hasDrift = true;
        }
        writeOut(`  ${entry.status.padEnd(12)} ${entry.file}`);
      }
      return hasDrift ? 2 : 0;
    }
    default: {
      writeErr(`Unknown command: ${args.command}`);
      printHelp();
      return 1;
    }
  }
}

try {
  process.exitCode = await main();
} catch (err: unknown) {
  const message = err instanceof Error ? err.message : String(err);
  writeErr(`error: ${message}`);
  process.exitCode = 1;
}
