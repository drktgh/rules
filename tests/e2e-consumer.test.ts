import { spawnSync } from "node:child_process";
import { afterEach, describe, expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const REPO_ROOT = path.resolve(import.meta.dir, "..");
const CLI_PATH = path.join(REPO_ROOT, "cli", "index.ts");
const tempDirs: string[] = [];

function createTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rules-e2e-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0, tempDirs.length)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function runCmd(
  bin: string,
  args: readonly string[],
  cwd: string,
  options?: {
    readonly stdin?: string;
    readonly env?: Record<string, string | undefined>;
  },
): { readonly status: number; readonly stdout: string; readonly stderr: string } {
  const res = spawnSync(bin, args, {
    cwd,
    input: options?.stdin,
    encoding: "utf8",
    env: options?.env ?? process.env,
  });
  return {
    status: res.status ?? 1,
    stdout: res.stdout ?? "",
    stderr: res.stderr ?? "",
  };
}

interface MatrixCase {
  readonly label: string;
  readonly stacks: string;
  readonly tsLinter?: "oxlint" | "biome";
  readonly expectedFiles: readonly string[];
}

const MATRIX: readonly MatrixCase[] = [
  {
    label: "ts + oxlint",
    stacks: "ts",
    tsLinter: "oxlint",
    expectedFiles: [".oxlintrc.json", ".oxfmtrc.json", ".rules/typescript/rules.md"],
  },
  {
    label: "ts + biome",
    stacks: "ts",
    tsLinter: "biome",
    expectedFiles: ["biome.json", ".rules/typescript/rules.md"],
  },
  {
    label: "effect",
    stacks: "effect",
    tsLinter: "oxlint",
    expectedFiles: [
      "tsconfig.json",
      ".rules/effect-ts/rules.md",
      ".agents/skills/effect-ts/SKILL.md",
    ],
  },
  {
    label: "go",
    stacks: "go",
    expectedFiles: [".golangci.yml", ".rules/golang/rules.md", ".agents/skills/go-standards/SKILL.md"],
  },
  {
    label: "rust",
    stacks: "rust",
    expectedFiles: ["clippy.toml", ".rules/rust/rules.md", ".agents/skills/rust-standards/SKILL.md"],
  },
  {
    label: "all stacks",
    stacks: "ts,effect,go,rust",
    tsLinter: "oxlint",
    expectedFiles: [
      ".oxlintrc.json",
      ".oxfmtrc.json",
      ".golangci.yml",
      "clippy.toml",
      ".opencode/plugins/drktgh-rules.ts",
      ".pi/extensions/drktgh-rules.ts",
    ],
  },
];

describe("E2E consumer repo matrix", () => {
  for (const item of MATRIX) {
    test(`init, sync idempotency, status, and ast-grep scan pass for ${item.label}`, () => {
      const target = createTempDir();

      const initArgs = [
        "run",
        CLI_PATH,
        "init",
        "--stacks",
        item.stacks,
        "--agents",
        "all",
        "--templates",
        "--yes",
        "--target",
        target,
      ];
      if (item.tsLinter !== undefined) {
        initArgs.push("--ts-linter", item.tsLinter);
      }

      const initRes = runCmd("bun", initArgs, REPO_ROOT);
      expect(initRes.status).toBe(0);

      for (const rel of item.expectedFiles) {
        expect(fs.existsSync(path.join(target, rel))).toBe(true);
      }

      const syncRes = runCmd(
        "bun",
        ["run", CLI_PATH, "sync", "--target", target],
        REPO_ROOT,
      );
      expect(syncRes.status).toBe(0);

      const statusRes = runCmd(
        "bun",
        ["run", CLI_PATH, "status", "--target", target],
        REPO_ROOT,
      );
      expect(statusRes.status).toBe(0);

      const scanRes = runCmd("ast-grep", ["scan", "--error"], target);
      expect(scanRes.status).toBe(0);
    });
  }
});

describe("E2E real git hooks and fork-contributor guardrails", () => {
  test("real git commit exercises commit-msg and pre-commit ast-grep gates", () => {
    const target = createTempDir();

    expect(runCmd("git", ["init"], target).status).toBe(0);
    expect(runCmd("git", ["config", "user.name", "Contributor"], target).status).toBe(0);
    expect(
      runCmd("git", ["config", "user.email", "contributor@example.com"], target).status,
    ).toBe(0);

    const initRes = runCmd(
      "bun",
      [
        "run",
        CLI_PATH,
        "init",
        "--stacks",
        "ts,effect,go,rust",
        "--agents",
        "all",
        "--yes",
        "--target",
        target,
      ],
      REPO_ROOT,
    );
    expect(initRes.status).toBe(0);

    fs.mkdirSync(path.join(target, "src"), { recursive: true });
    fs.writeFileSync(
      path.join(target, "src/clean.ts"),
      'export const greet = (name: string): string => `hi ${name}`;\n',
    );
    fs.writeFileSync(
      path.join(target, "src/clean.go"),
      "package main\nfunc ok() error { return nil }\n",
    );
    fs.writeFileSync(
      path.join(target, "src/clean.rs"),
      'pub fn ok() -> i32 { tracing::info!("ok"); 1 }\n',
    );

    expect(runCmd("git", ["add", "."], target).status).toBe(0);

    const badSubject = runCmd(
      "git",
      ["commit", "-m", "feat(app): trailing period."],
      target,
    );
    expect(badSubject.status).not.toBe(0);

    const missingBlank = runCmd(
      "git",
      ["commit", "-m", "feat(app): add clean files\nMissing blank line"],
      target,
    );
    expect(missingBlank.status).not.toBe(0);

    const longBodyLine =
      "This body line is intentionally way over seventy-two characters so commit-msg rejects it.";
    const tooLong = runCmd(
      "git",
      ["commit", "-m", "feat(app): add clean files", "-m", longBodyLine],
      target,
    );
    expect(tooLong.status).not.toBe(0);

    const aiCoauthorRejected = runCmd(
      "git",
      [
        "commit",
        "-m",
        "feat(app): add clean files",
        "-m",
        "Co-authored-by: Claude <noreply@anthropic.com>",
      ],
      target,
    );
    expect(aiCoauthorRejected.status).not.toBe(0);

    const validCommit = runCmd(
      "git",
      [
        "commit",
        "-m",
        "feat(app): add clean multi-language sample",
        "-m",
        [
          "Provide clean TypeScript, Go, and Rust files matching project rules.",
          "",
          "Reference: https://example.com/very/long/url/that/exceeds/seventy/two/chars",
          "Assisted-by: Claude Code (Claude)",
        ].join("\n"),
      ],
      target,
    );
    expect(validCommit.status).toBe(0);

    // Bad AST files must be blocked by pre-commit hook
    fs.writeFileSync(path.join(target, "src/bad.ts"), "export const x: any = 1;\n");
    fs.writeFileSync(
      path.join(target, "src/bad.go"),
      'package main\nfunc boom() { panic("x") }\n',
    );
    fs.writeFileSync(
      path.join(target, "src/bad.rs"),
      'pub fn loud() { println!("hi"); }\n',
    );
    expect(runCmd("git", ["add", "src/"], target).status).toBe(0);

    const blockedPreCommit = runCmd(
      "git",
      ["commit", "-m", "fix(app): add invalid snippets"],
      target,
    );
    expect(blockedPreCommit.status).not.toBe(0);
    const combined = `${blockedPreCommit.stdout}\n${blockedPreCommit.stderr}`;
    expect(combined).toContain("ts/no-explicit-any");
    expect(combined).toContain("go/no-panic");
    expect(combined).toContain("rust/no-println-use-tracing");
  });

  test("synced guard.ts allows fork git commits without but while still blocking --no-verify and .env", () => {
    const target = createTempDir();

    const initRes = runCmd(
      "bun",
      [
        "run",
        CLI_PATH,
        "init",
        "--stacks",
        "ts",
        "--agents",
        "antigravity",
        "--no-hooks",
        "--no-ci",
        "--no-github",
        "--yes",
        "--target",
        target,
      ],
      REPO_ROOT,
    );
    expect(initRes.status).toBe(0);

    const guardPath = path.join(target, ".rules/hooks/guard.ts");
    const forkEnv = { ...process.env, RULES_ASSUME_BUT: "0" };

    const gitCommitOk = runCmd(
      "bun",
      ["run", guardPath, "--format", "antigravity", "--event", "PreToolUse"],
      target,
      {
        env: forkEnv,
        stdin: JSON.stringify({
          cwd: target,
          toolCall: { name: "run_command", args: { CommandLine: 'git commit -m "feat: fork"' } },
        }),
      },
    );
    expect(gitCommitOk.status).toBe(0);
    expect(JSON.parse(gitCommitOk.stdout)).toEqual({ decision: "allow" });

    const noVerifyDenied = runCmd(
      "bun",
      ["run", guardPath, "--format", "antigravity", "--event", "PreToolUse"],
      target,
      {
        env: forkEnv,
        stdin: JSON.stringify({
          cwd: target,
          toolCall: { name: "run_command", args: { CommandLine: "git commit --no-verify -m x" } },
        }),
      },
    );
    expect(noVerifyDenied.status).toBe(0);
    expect((JSON.parse(noVerifyDenied.stdout) as { decision: string }).decision).toBe(
      "deny",
    );

    const envDenied = runCmd(
      "bun",
      ["run", guardPath, "--format", "antigravity", "--event", "PreToolUse"],
      target,
      {
        env: forkEnv,
        stdin: JSON.stringify({
          cwd: target,
          toolCall: { name: "read_file", args: { Path: ".env" } },
        }),
      },
    );
    expect(envDenied.status).toBe(0);
    expect((JSON.parse(envDenied.stdout) as { decision: string }).decision).toBe(
      "deny",
    );
  });

  test("pre-commit staged diff secret scan blocks leaked credentials and honors rules:allow-secret", () => {
    const target = createTempDir();

    expect(runCmd("git", ["init"], target).status).toBe(0);
    expect(runCmd("git", ["config", "user.name", "Contributor"], target).status).toBe(0);
    expect(
      runCmd("git", ["config", "user.email", "contributor@example.com"], target).status,
    ).toBe(0);

    const initRes = runCmd(
      "bun",
      [
        "run",
        CLI_PATH,
        "init",
        "--stacks",
        "core",
        "--agents",
        "none",
        "--no-ci",
        "--no-github",
        "--yes",
        "--target",
        target,
      ],
      REPO_ROOT,
    );
    expect(initRes.status).toBe(0);

    const syntheticSecret = ["ghp", "_", "Q".repeat(36)].join("");
    fs.writeFileSync(
      path.join(target, "config.txt"),
      `TOKEN=${syntheticSecret}\n`,
    );
    expect(runCmd("git", ["add", "config.txt"], target).status).toBe(0);

    const blocked = runCmd(
      "git",
      ["commit", "-m", "chore: add config fixture"],
      target,
    );
    expect(blocked.status).not.toBe(0);
    expect(blocked.stderr).toContain("hardcoded credential");

    fs.writeFileSync(
      path.join(target, "config.txt"),
      `TOKEN=${syntheticSecret} # rules:allow-secret\n`,
    );
    expect(runCmd("git", ["add", "config.txt"], target).status).toBe(0);

    const allowed = runCmd(
      "git",
      ["commit", "-m", "chore: add exempted test fixture"],
      target,
    );
    expect(allowed.status).toBe(0);
  });

  test("init auto-detects stacks without --stacks and prints onboarding next steps", () => {
    const target = createTempDir();
    fs.writeFileSync(
      path.join(target, "package.json"),
      JSON.stringify({
        name: "auto-detect-app",
        dependencies: { effect: "^3.0.0" },
      }),
    );
    fs.writeFileSync(
      path.join(target, "Cargo.toml"),
      '[package]\nname = "auto-detect-app"\nversion = "0.1.0"\n',
    );

    const initRes = runCmd(
      "bun",
      [
        "run",
        CLI_PATH,
        "init",
        "--yes",
        "--no-hooks",
        "--no-ci",
        "--no-github",
        "--target",
        target,
      ],
      REPO_ROOT,
    );
    expect(initRes.status).toBe(0);
    expect(initRes.stdout).toContain("Detected stacks: core, ts, effect, rust");
    expect(initRes.stdout).toContain("Next steps:");
    expect(initRes.stdout).toContain("Managed vs. Yours to edit:");

    const manifest = JSON.parse(
      fs.readFileSync(path.join(target, ".rules.json"), "utf8"),
    ) as { stacks: string[] };
    expect(manifest.stacks).toEqual(["core", "ts", "effect", "rust"]);
  });
});
