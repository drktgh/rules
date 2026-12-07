import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { resolveDogfoodMappings } from "./dogfood.ts";
import {
  type CommandOutput,
  type CommandRunner,
  auditGitHubGovernance,
} from "./github.ts";
import { type StackId, type TsLinter } from "./stacks.ts";
import {
  type RulesManifest,
  checkStatus,
  readManifestIfExists,
} from "./sync.ts";

export type DoctorStatus = "pass" | "warn" | "fail";

export type DoctorCategory =
  | "vcs"
  | "hooks"
  | "sync"
  | "ast"
  | "linters"
  | "agents"
  | "github";

export interface DoctorCheck {
  readonly id: string;
  readonly category: DoctorCategory;
  readonly status: DoctorStatus;
  readonly summary: string;
  readonly detail?: string;
  readonly remediation?: string;
}

export interface DoctorSummary {
  readonly pass: number;
  readonly warn: number;
  readonly fail: number;
}

export interface DoctorReport {
  readonly targetDir: string;
  readonly ok: boolean;
  readonly summary: DoctorSummary;
  readonly checks: readonly DoctorCheck[];
}

export type ExecRunner = (
  cmd: string,
  args: readonly string[],
  cwd?: string,
) => CommandOutput;

export const defaultExecRunner: ExecRunner = (cmd, args, cwd) => {
  const res = spawnSync(cmd, args, {
    cwd,
    encoding: "utf8",
  });
  return {
    status: res.status ?? 1,
    stdout: res.stdout ?? "",
    stderr: res.stderr ?? (res.error !== undefined ? res.error.message : ""),
  };
};

export interface DoctorOptions {
  readonly repoRoot: string;
  readonly targetDir: string;
  readonly github?: boolean;
  readonly repo?: string;
  readonly execRunner?: ExecRunner;
  readonly ghRunner?: CommandRunner;
}

function firstLine(text: string): string {
  const trimmed = text.trim();
  const idx = trimmed.indexOf("\n");
  return idx === -1 ? trimmed : trimmed.slice(0, idx).trim();
}

function isExecutable(filePath: string): boolean {
  try {
    fs.accessSync(filePath, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function checkVcs(exec: ExecRunner, targetDir: string): DoctorCheck {
  const res = exec("but", ["--version"], targetDir);
  if (res.status === 0) {
    const ver = firstLine(res.stdout) || "installed";
    return {
      id: "vcs/but",
      category: "vcs",
      status: "pass",
      summary: `GitButler CLI available (${ver})`,
    };
  }
  return {
    id: "vcs/but",
    category: "vcs",
    status: "warn",
    summary: "GitButler CLI (`but`) not found on PATH",
    remediation: "Install GitButler or run standard git on forks per AGENTS.md",
  };
}

function checkHooks(
  exec: ExecRunner,
  targetDir: string,
  manifest: RulesManifest | undefined,
): readonly DoctorCheck[] {
  const hooksExpected =
    manifest === undefined
      ? fs.existsSync(path.join(targetDir, ".githooks"))
      : manifest.hooks;
  if (!hooksExpected) {
    return [];
  }

  const checks: DoctorCheck[] = [];

  const inGitRes = exec(
    "git",
    ["-C", targetDir, "rev-parse", "--is-inside-work-tree"],
    targetDir,
  );
  if (inGitRes.status === 0 && inGitRes.stdout.trim() === "true") {
    const hookCfg = exec(
      "git",
      ["-C", targetDir, "config", "--get", "core.hooksPath"],
      targetDir,
    );
    const configured = hookCfg.stdout.trim();
    if (hookCfg.status === 0 && configured === ".githooks") {
      checks.push({
        id: "hooks/path",
        category: "hooks",
        status: "pass",
        summary: "git core.hooksPath is set to .githooks",
      });
    } else {
      checks.push({
        id: "hooks/path",
        category: "hooks",
        status: "fail",
        summary:
          configured.length > 0
            ? `git core.hooksPath is "${configured}" instead of ".githooks"`
            : "git core.hooksPath is not configured",
        remediation: "Run: git config core.hooksPath .githooks",
      });
    }
  } else {
    checks.push({
      id: "hooks/path",
      category: "hooks",
      status: "warn",
      summary: "Target directory is not a git work tree; skipped core.hooksPath check",
    });
  }

  if (hooksExpected) {
    const missingOrNonExec: string[] = [];
    for (const hookName of ["commit-msg", "pre-commit"] as const) {
      const hookPath = path.join(targetDir, ".githooks", hookName);
      if (!fs.existsSync(hookPath)) {
        missingOrNonExec.push(`.githooks/${hookName} (missing)`);
      } else if (!isExecutable(hookPath)) {
        missingOrNonExec.push(`.githooks/${hookName} (not executable)`);
      }
    }
    checks.push(
      missingOrNonExec.length === 0
        ? {
            id: "hooks/files",
            category: "hooks",
            status: "pass",
            summary: ".githooks/commit-msg and .githooks/pre-commit are present and executable",
          }
        : {
            id: "hooks/files",
            category: "hooks",
            status: "fail",
            summary: "Git hook files missing or not executable",
            detail: missingOrNonExec.join(", "),
            remediation: "Run: rules sync (or chmod +x .githooks/*)",
          },
    );
  }

  return checks;
}

function checkSync(repoRoot: string, targetDir: string): DoctorCheck {
  if (path.resolve(targetDir) === path.resolve(repoRoot)) {
    const mappings = resolveDogfoodMappings(repoRoot);
    const drifted: string[] = [];
    for (const mapping of mappings) {
      const absSrc = path.join(repoRoot, mapping.source);
      const absDst = path.join(repoRoot, mapping.target);
      if (!fs.existsSync(absDst)) {
        drifted.push(`${mapping.target} (missing)`);
        continue;
      }
      if (
        fs.readFileSync(absSrc, "utf8") !== fs.readFileSync(absDst, "utf8")
      ) {
        drifted.push(mapping.target);
      }
    }
    return drifted.length === 0
      ? {
          id: "sync/status",
          category: "sync",
          status: "pass",
          summary: `All ${mappings.length} dogfooded files match canonical sources`,
        }
      : {
          id: "sync/status",
          category: "sync",
          status: "fail",
          summary: `${drifted.length} dogfooded file(s) drifted from canonical sources`,
          detail: drifted.join(", "),
          remediation: "Run: bun run dogfood:sync",
        };
  }

  const manifest = readManifestIfExists(targetDir);
  if (manifest === undefined) {
    return {
      id: "sync/status",
      category: "sync",
      status: "fail",
      summary: "No .rules.json manifest found in target repository",
      remediation: "Run: rules init --stacks <stacks>",
    };
  }

  const statusResult = checkStatus(targetDir, repoRoot);
  const issues = statusResult.entries.filter(
    (e) => e.status === "modified" || e.status === "missing",
  );
  if (issues.length === 0) {
    return {
      id: "sync/status",
      category: "sync",
      status: "pass",
      summary: `All ${statusResult.entries.length} managed files match drktgh/rules (${manifest.stacks.join(", ")})`,
    };
  }

  return {
    id: "sync/status",
    category: "sync",
    status: "fail",
    summary: `${issues.length} managed file(s) missing or modified`,
    detail: issues.map((e) => `${e.file} (${e.status})`).join(", "),
    remediation: "Run: rules sync",
  };
}

function detectAstGrepBinary(exec: ExecRunner, cwd: string): {
  readonly bin?: string;
  readonly version?: string;
} {
  const astGrepRes = exec("ast-grep", ["--version"], cwd);
  if (astGrepRes.status === 0) {
    return {
      bin: "ast-grep",
      version: firstLine(astGrepRes.stdout) || "installed",
    };
  }
  const sgRes = exec("sg", ["--version"], cwd);
  const sgCombined = `${sgRes.stdout}\n${sgRes.stderr}`;
  if (sgRes.status === 0 && sgCombined.includes("ast-grep")) {
    return {
      bin: "sg",
      version: firstLine(sgCombined) || "installed",
    };
  }
  return {};
}

function checkAstGrep(exec: ExecRunner, targetDir: string): readonly DoctorCheck[] {
  const hasSgConfig = fs.existsSync(path.join(targetDir, "sgconfig.yml"));
  const astInfo = detectAstGrepBinary(exec, targetDir);

  if (astInfo.bin === undefined) {
    return [
      {
        id: "ast/binary",
        category: "ast",
        status: hasSgConfig ? "fail" : "warn",
        summary: "ast-grep binary not found on PATH",
        remediation: "Install via: bun add -g @ast-grep/cli",
      },
    ];
  }

  const checks: DoctorCheck[] = [
    {
      id: "ast/binary",
      category: "ast",
      status: "pass",
      summary: `ast-grep available (${astInfo.version ?? astInfo.bin})`,
    },
  ];

  if (hasSgConfig) {
    const scanRes = exec(astInfo.bin, ["scan", "--error"], targetDir);
    if (scanRes.status === 0) {
      checks.push({
        id: "ast/scan",
        category: "ast",
        status: "pass",
        summary: "ast-grep scan --error passed with zero findings",
      });
    } else {
      checks.push({
        id: "ast/scan",
        category: "ast",
        status: "fail",
        summary: "ast-grep scan --error reported violations",
        detail: firstLine(scanRes.stdout || scanRes.stderr),
        remediation: `Run: ${astInfo.bin} scan --error`,
      });
    }
  }

  return checks;
}

function inferLocalStacks(
  repoRoot: string,
  targetDir: string,
  manifest: RulesManifest | undefined,
): {
  readonly stacks: readonly StackId[];
  readonly tsLinter?: TsLinter;
} {
  if (manifest !== undefined) {
    return {
      stacks: manifest.stacks,
      ...(manifest.tsLinter !== undefined ? { tsLinter: manifest.tsLinter } : {}),
    };
  }
  if (path.resolve(targetDir) === path.resolve(repoRoot)) {
    return { stacks: ["core", "ts"] };
  }
  return { stacks: ["core"] };
}

interface StackToolSpec {
  readonly args: readonly string[];
  readonly remediation?: string;
}

function checkStackLinters(
  exec: ExecRunner,
  targetDir: string,
  stacks: readonly StackId[],
  tsLinter: TsLinter | undefined,
): readonly DoctorCheck[] {
  const tools = new Map<string, StackToolSpec>();

  if (stacks.includes("ts") || stacks.includes("effect")) {
    tools.set("bun", { args: ["--version"] });
    if (tsLinter === "biome") {
      tools.set("biome", { args: ["--version"] });
    } else if (tsLinter === "oxlint") {
      tools.set("oxlint", { args: ["--version"] });
      tools.set("oxfmt", { args: ["--version"] });
    }
  }
  if (stacks.includes("go")) {
    tools.set("go", { args: ["version"] });
    tools.set("golangci-lint", { args: ["version"] });
  }
  if (stacks.includes("rust")) {
    tools.set("cargo", { args: ["--version"] });
    tools.set("sccache", {
      args: ["--version"],
      remediation:
        'Install sccache and set rustc-wrapper = "sccache" in ~/.cargo/config.toml to share Rust artifacts across worktrees',
    });
    tools.set("cargo-nextest", {
      args: ["--version"],
      remediation:
        "Install cargo-nextest for faster parallel Rust test execution",
    });
  }

  const checks: DoctorCheck[] = [];
  for (const [tool, spec] of tools) {
    const res = exec(tool, spec.args, targetDir);
    checks.push(
      res.status === 0
        ? {
            id: `linters/${tool}`,
            category: "linters",
            status: "pass",
            summary: `${tool} available (${firstLine(res.stdout) || "installed"})`,
          }
        : {
            id: `linters/${tool}`,
            category: "linters",
            status: "warn",
            summary: `${tool} not found on PATH`,
            ...(spec.remediation !== undefined
              ? { remediation: spec.remediation }
              : {}),
          },
    );
  }
  return checks;
}

function checkAgentsHooks(
  repoRoot: string,
  targetDir: string,
  manifest: RulesManifest | undefined,
): DoctorCheck | undefined {
  const isSelf = path.resolve(targetDir) === path.resolve(repoRoot);
  const agentsExpected = isSelf
    ? true
    : manifest !== undefined
      ? manifest.agents.length > 0
      : fs.existsSync(path.join(targetDir, ".agents", "hooks.json")) ||
        fs.existsSync(path.join(targetDir, ".claude", "settings.json"));

  if (!agentsExpected) {
    return undefined;
  }

  const policyPath = path.join(targetDir, ".rules", "hooks", "policy.ts");
  const guardPath = path.join(targetDir, ".rules", "hooks", "guard.ts");
  const missing: string[] = [];
  if (!fs.existsSync(policyPath)) {
    missing.push(".rules/hooks/policy.ts");
  }
  if (!fs.existsSync(guardPath)) {
    missing.push(".rules/hooks/guard.ts");
  }

  return missing.length === 0
    ? {
        id: "agents/hooks",
        category: "agents",
        status: "pass",
        summary: "Cross-agent hook guard scripts (.rules/hooks/{policy,guard}.ts) present",
      }
    : {
        id: "agents/hooks",
        category: "agents",
        status: "fail",
        summary: `Missing agent hook file(s): ${missing.join(", ")}`,
        remediation: isSelf ? "Run: bun run dogfood:sync" : "Run: rules sync",
      };
}

/**
 * Runs a local repository health check (and optional read-only GitHub
 * governance drift audit when `options.github` is true).
 */
export function runDoctor(options: DoctorOptions): DoctorReport {
  const exec = options.execRunner ?? defaultExecRunner;
  const manifest = readManifestIfExists(options.targetDir);
  const checks: DoctorCheck[] = [];

  checks.push(checkVcs(exec, options.targetDir));
  checks.push(...checkHooks(exec, options.targetDir, manifest));
  checks.push(checkSync(options.repoRoot, options.targetDir));
  checks.push(...checkAstGrep(exec, options.targetDir));

  const stackInfo = inferLocalStacks(
    options.repoRoot,
    options.targetDir,
    manifest,
  );
  checks.push(
    ...checkStackLinters(
      exec,
      options.targetDir,
      stackInfo.stacks,
      stackInfo.tsLinter,
    ),
  );

  const agentCheck = checkAgentsHooks(
    options.repoRoot,
    options.targetDir,
    manifest,
  );
  if (agentCheck !== undefined) {
    checks.push(agentCheck);
  }

  if (options.github === true) {
    try {
      const ghAudit = auditGitHubGovernance({
        cwd: options.targetDir,
        ...(options.repo !== undefined ? { repo: options.repo } : {}),
        ...(options.ghRunner !== undefined ? { runner: options.ghRunner } : {}),
      });
      for (const ghCheck of ghAudit.checks) {
        checks.push({
          id: ghCheck.id,
          category: "github",
          status: ghCheck.status,
          summary: ghCheck.summary,
          ...(ghCheck.detail !== undefined ? { detail: ghCheck.detail } : {}),
          ...(ghCheck.remediation !== undefined
            ? { remediation: ghCheck.remediation }
            : {}),
        });
      }
    } catch (err: unknown) {
      const detail = err instanceof Error ? err.message : String(err);
      checks.push({
        id: "github/audit",
        category: "github",
        status: "fail",
        summary: "GitHub governance audit failed to run",
        detail,
        remediation: "Ensure `gh auth status` succeeds or pass --repo <owner/name>",
      });
    }
  }

  let pass = 0;
  let warn = 0;
  let fail = 0;
  for (const check of checks) {
    if (check.status === "pass") {
      pass += 1;
    } else if (check.status === "warn") {
      warn += 1;
    } else {
      fail += 1;
    }
  }

  return {
    targetDir: options.targetDir,
    ok: fail === 0,
    summary: { pass, warn, fail },
    checks,
  };
}

/**
 * Formats a `DoctorReport` as a concise terminal scorecard.
 */
export function formatDoctorReport(report: DoctorReport): string {
  const lines: string[] = [
    `drktgh/rules doctor (${report.targetDir})`,
    "",
  ];
  for (const check of report.checks) {
    const tag = check.status.toUpperCase().padEnd(4);
    lines.push(`  [${tag}] ${check.id.padEnd(28)} ${check.summary}`);
    if (check.detail !== undefined && check.detail.length > 0) {
      lines.push(`         detail: ${check.detail}`);
    }
    if (check.remediation !== undefined && check.remediation.length > 0) {
      lines.push(`         fix:    ${check.remediation}`);
    }
  }
  lines.push(
    "",
    `Summary: ${report.summary.pass} passed, ${report.summary.warn} warning(s), ${report.summary.fail} failed`,
  );
  return `${lines.join("\n")}\n`;
}
