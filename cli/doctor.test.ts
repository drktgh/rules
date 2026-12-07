import { spawnSync } from "node:child_process";
import { afterEach, describe, expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  type ExecRunner,
  formatDoctorReport,
  runDoctor,
} from "./doctor.ts";
import { type CommandRunner, STANDARD_LABELS } from "./github.ts";
import { syncTarget } from "./sync.ts";

const REPO_ROOT = path.resolve(import.meta.dir, "..");
const tempDirs: string[] = [];

function createTempRepo(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rules-doctor-test-"));
  tempDirs.push(dir);
  const initRes = spawnSync("git", ["init", "-q"], {
    cwd: dir,
    encoding: "utf8",
  });
  expect(initRes.status).toBe(0);
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0, tempDirs.length)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function createHealthyExecRunner(): ExecRunner {
  return (cmd, args) => {
    if (cmd === "but") {
      return { status: 0, stdout: "but 0.23.4\n", stderr: "" };
    }
    if (cmd === "ast-grep") {
      if (args[0] === "--version") {
        return { status: 0, stdout: "ast-grep 0.51.1\n", stderr: "" };
      }
      return { status: 0, stdout: "", stderr: "" };
    }
    if (cmd === "oxlint" || cmd === "oxfmt") {
      return { status: 0, stdout: "1.0.0\n", stderr: "" };
    }
    if (cmd === "git") {
      const res = spawnSync(cmd, args, { encoding: "utf8" });
      return {
        status: res.status ?? 1,
        stdout: res.stdout ?? "",
        stderr: res.stderr ?? "",
      };
    }
    if (cmd === "bun") {
      return { status: 0, stdout: "1.4.4\n", stderr: "" };
    }
    return { status: 1, stdout: "", stderr: "not installed" };
  };
}

describe("rules doctor", () => {
  test("passes all checks on a freshly synced consumer repository", () => {
    const targetDir = createTempRepo();
    syncTarget({
      repoRoot: REPO_ROOT,
      targetDir,
      stacks: ["ts"],
      tsLinter: "oxlint",
      agents: ["antigravity", "claude"],
      hooks: true,
      ci: true,
      github: true,
      templates: true,
      force: false,
      dryRun: false,
    });

    const report = runDoctor({
      repoRoot: REPO_ROOT,
      targetDir,
      execRunner: createHealthyExecRunner(),
    });

    expect(report.ok).toBe(true);
    expect(report.summary.fail).toBe(0);
    expect(report.checks.find((c) => c.id === "sync/status")?.status).toBe("pass");
    expect(report.checks.find((c) => c.id === "hooks/path")?.status).toBe("pass");
    expect(report.checks.find((c) => c.id === "agents/hooks")?.status).toBe("pass");

    const text = formatDoctorReport(report);
    expect(text).toContain("drktgh/rules doctor");
    expect(text).toContain("0 failed");
  });

  test("flags wrong core.hooksPath and managed file drift", () => {
    const targetDir = createTempRepo();
    syncTarget({
      repoRoot: REPO_ROOT,
      targetDir,
      stacks: ["ts"],
      tsLinter: "oxlint",
      agents: ["antigravity"],
      hooks: true,
      ci: false,
      github: false,
      templates: false,
      force: false,
      dryRun: false,
    });

    spawnSync("git", ["-C", targetDir, "config", "core.hooksPath", ".git/hooks"], {
      encoding: "utf8",
    });
    fs.writeFileSync(
      path.join(targetDir, ".rules/core/commits.md"),
      "# drifted\n",
      "utf8",
    );

    const report = runDoctor({
      repoRoot: REPO_ROOT,
      targetDir,
      execRunner: createHealthyExecRunner(),
    });

    expect(report.ok).toBe(false);
    expect(report.checks.find((c) => c.id === "hooks/path")?.status).toBe("fail");
    expect(report.checks.find((c) => c.id === "sync/status")?.status).toBe("fail");
    expect(report.summary.fail).toBeGreaterThanOrEqual(2);
  });

  test("verifies self dogfood parity on drktgh/rules root", () => {
    const report = runDoctor({
      repoRoot: REPO_ROOT,
      targetDir: REPO_ROOT,
      execRunner: createHealthyExecRunner(),
    });

    expect(report.checks.find((c) => c.id === "sync/status")?.status).toBe("pass");
    expect(report.checks.find((c) => c.id === "agents/hooks")?.status).toBe("pass");
  });

  test("includes GitHub governance checks when github: true", () => {
    const targetDir = createTempRepo();
    syncTarget({
      repoRoot: REPO_ROOT,
      targetDir,
      stacks: ["core"],
      agents: [],
      hooks: true,
      ci: false,
      github: false,
      templates: false,
      force: false,
      dryRun: false,
    });

    const ghRunner: CommandRunner = (args) => {
      const joined = args.join(" ");
      if (joined === "api repos/drktgh/rules") {
        return {
          status: 0,
          stdout: JSON.stringify({
            allow_squash_merge: true,
            allow_merge_commit: false,
            allow_rebase_merge: false,
            squash_merge_commit_title: "PR_TITLE",
            squash_merge_commit_message: "COMMIT_MESSAGES",
            delete_branch_on_merge: true,
            allow_auto_merge: true,
            has_wiki: false,
          }),
          stderr: "",
        };
      }
      if (joined === "api repos/drktgh/rules/actions/permissions/workflow") {
        return {
          status: 0,
          stdout: JSON.stringify({
            default_workflow_permissions: "read",
            can_approve_pull_request_reviews: true,
          }),
          stderr: "",
        };
      }
      if (joined === "api repos/drktgh/rules/vulnerability-alerts") {
        return { status: 0, stdout: "", stderr: "" };
      }
      if (joined.startsWith("label list ")) {
        return {
          status: 0,
          stdout: JSON.stringify(STANDARD_LABELS.map((l) => ({ name: l.name }))),
          stderr: "",
        };
      }
      if (joined === "api repos/drktgh/rules/rulesets") {
        return {
          status: 0,
          stdout: JSON.stringify([
            { id: 1, name: "protect-main", enforcement: "active" },
            { id: 2, name: "protect-semver-tags", enforcement: "active" },
          ]),
          stderr: "",
        };
      }
      return { status: 1, stdout: "", stderr: "unexpected" };
    };

    const report = runDoctor({
      repoRoot: REPO_ROOT,
      targetDir,
      github: true,
      repo: "drktgh/rules",
      execRunner: createHealthyExecRunner(),
      ghRunner,
    });

    expect(report.ok).toBe(true);
    const ghChecks = report.checks.filter((c) => c.category === "github");
    expect(ghChecks).toHaveLength(5);
    expect(ghChecks.every((c) => c.status === "pass")).toBe(true);
  });

  test("skips hooks/path when manifest disables hooks and skips agents/hooks when agents: []", () => {
    const targetDir = createTempRepo();
    fs.mkdirSync(path.join(targetDir, ".claude"), { recursive: true });
    fs.writeFileSync(path.join(targetDir, ".claude/settings.json"), "{}\n", "utf8");

    syncTarget({
      repoRoot: REPO_ROOT,
      targetDir,
      stacks: ["core"],
      agents: [],
      hooks: false,
      ci: false,
      github: false,
      templates: false,
      force: false,
      dryRun: false,
    });

    const report = runDoctor({
      repoRoot: REPO_ROOT,
      targetDir,
      execRunner: createHealthyExecRunner(),
    });

    expect(report.ok).toBe(true);
    expect(report.checks.find((c) => c.id === "hooks/path")).toBeUndefined();
    expect(report.checks.find((c) => c.id === "agents/hooks")).toBeUndefined();
  });

  test("checks cargo, sccache, and cargo-nextest for rust stack and warns gracefully when optional tools are missing", () => {
    const targetDir = createTempRepo();
    syncTarget({
      repoRoot: REPO_ROOT,
      targetDir,
      stacks: ["rust"],
      agents: [],
      hooks: false,
      ci: false,
      github: false,
      templates: false,
      force: false,
      dryRun: false,
    });

    const missingRunner: ExecRunner = (cmd, args) => {
      if (cmd === "cargo") {
        return { status: 0, stdout: "cargo 1.100.0\n", stderr: "" };
      }
      if (cmd === "but" || cmd === "ast-grep") {
        return createHealthyExecRunner()(cmd, args, targetDir);
      }
      return { status: 1, stdout: "", stderr: "not installed" };
    };

    const warnReport = runDoctor({
      repoRoot: REPO_ROOT,
      targetDir,
      execRunner: missingRunner,
    });
    expect(warnReport.ok).toBe(true);
    expect(warnReport.checks.find((c) => c.id === "linters/cargo")?.status).toBe(
      "pass",
    );
    const sccacheWarn = warnReport.checks.find(
      (c) => c.id === "linters/sccache",
    );
    expect(sccacheWarn?.status).toBe("warn");
    expect(sccacheWarn?.remediation).toContain("~/.cargo/config.toml");
    const nextestWarn = warnReport.checks.find(
      (c) => c.id === "linters/cargo-nextest",
    );
    expect(nextestWarn?.status).toBe("warn");
    expect(nextestWarn?.remediation).toContain("cargo-nextest");

    const installedRunner: ExecRunner = (cmd, args) => {
      if (cmd === "sccache") {
        return { status: 0, stdout: "sccache 0.17.0\n", stderr: "" };
      }
      if (cmd === "cargo-nextest") {
        return { status: 0, stdout: "cargo-nextest 0.9.0\n", stderr: "" };
      }
      return missingRunner(cmd, args, targetDir);
    };

    const passReport = runDoctor({
      repoRoot: REPO_ROOT,
      targetDir,
      execRunner: installedRunner,
    });
    expect(passReport.ok).toBe(true);
    expect(
      passReport.checks.find((c) => c.id === "linters/sccache")?.status,
    ).toBe("pass");
    expect(
      passReport.checks.find((c) => c.id === "linters/cargo-nextest")?.status,
    ).toBe("pass");
  });
});
