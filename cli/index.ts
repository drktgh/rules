#!/usr/bin/env bun
import path from "node:path";
import { STACKS, STACK_ORDER } from "./stacks.ts";
import {
  checkStatus,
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
  rules init --stacks <csv> [--target <dir>] [--no-hooks] [--no-ci] [--templates] [--force] [--dry-run]
  rules sync [--target <dir>] [--force] [--dry-run]
  rules status [--target <dir>]
  rules --help

Commands:
  list      List available rule stacks
  init      Initialize rules, ast-grep configs, hooks, and CI in a target repo
  sync      Re-sync a target repo using its existing .rules.json manifest
  status    Check whether managed files in target match drktgh/rules

Options:
  --stacks <csv>   Comma-separated stacks (e.g. ts,effect or go,rust)
  --target <dir>   Target repository directory (default: current directory)
  --no-hooks       Skip syncing .githooks/ and configuring core.hooksPath
  --no-ci          Skip syncing .github/workflows/rules-governance.yml
  --templates      Also copy stack starter configs (biome.json, .golangci.yml, etc.)
  --force          Overwrite existing template files when --templates is set
  --dry-run        Print planned operations without writing files
  -h, --help       Show this help message`);
}

interface ParsedArgs {
  readonly command: string;
  readonly stacksCsv?: string;
  readonly targetDir: string;
  readonly hooks: boolean;
  readonly ci: boolean;
  readonly templates: boolean;
  readonly force: boolean;
  readonly dryRun: boolean;
  readonly help: boolean;
}

function parseCliArgs(argv: readonly string[]): ParsedArgs {
  let command = "";
  let stacksCsv: string | undefined;
  let targetDir = process.cwd();
  let hooks = true;
  let ci = true;
  let templates = false;
  let force = false;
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
    if (arg === "--no-hooks") {
      hooks = false;
      continue;
    }
    if (arg === "--no-ci") {
      ci = false;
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
    if (arg === "--stacks") {
      const next = argv[i + 1];
      if (next === undefined) {
        throw new Error("Missing value for --stacks");
      }
      stacksCsv = next;
      i += 1;
      continue;
    }
    if (arg === "--target") {
      const next = argv[i + 1];
      if (next === undefined) {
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
    throw new Error(`Unknown argument: ${arg}`);
  }

  return {
    command,
    targetDir,
    hooks,
    ci,
    templates,
    force,
    dryRun,
    help,
    ...(stacksCsv !== undefined ? { stacksCsv } : {}),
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

function main(): number {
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
      const stacks =
        args.stacksCsv !== undefined ? args.stacksCsv.split(",") : ["core"];
      const result = syncTarget({
        repoRoot,
        targetDir: args.targetDir,
        stacks,
        hooks: args.hooks,
        ci: args.ci,
        templates: args.templates,
        force: args.force,
        dryRun: args.dryRun,
      });
      printSyncSummary(result, args.dryRun);
      return 0;
    }
    case "sync": {
      const existing = loadTargetManifest(args.targetDir);
      const stacks =
        args.stacksCsv !== undefined
          ? args.stacksCsv.split(",")
          : existing.stacks;
      const result = syncTarget({
        repoRoot,
        targetDir: args.targetDir,
        stacks,
        hooks: existing.hooks,
        ci: existing.ci,
        templates: existing.templates || args.templates,
        force: args.force,
        dryRun: args.dryRun,
      });
      printSyncSummary(result, args.dryRun);
      return 0;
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
  process.exitCode = main();
} catch (err: unknown) {
  const message = err instanceof Error ? err.message : String(err);
  writeErr(`error: ${message}`);
  process.exitCode = 1;
}
