import { afterEach, describe, expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseLinterChoice, resolveStacks } from "./stacks.ts";
import {
  buildDependabotConfig,
  buildStarterCiWorkflow,
  checkStatus,
  detectStacks,
  syncTarget,
} from "./sync.ts";

const REPO_ROOT = path.resolve(import.meta.dir, "..");
const tempDirs: string[] = [];

function createTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rules-cli-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0, tempDirs.length)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("resolveStacks", () => {
  test("always includes core and expands effect dependency on ts", () => {
    expect(resolveStacks(["effect"])).toEqual(["core", "ts", "effect"]);
  });

  test("deduplicates and returns canonical stack order", () => {
    expect(resolveStacks(["rust", "ts", "core", "rust"])).toEqual([
      "core",
      "ts",
      "rust",
    ]);
  });

  test("rejects unknown stack identifiers", () => {
    expect(() => resolveStacks(["python"])).toThrow('Unknown stack "python"');
  });
});

describe("syncTarget and checkStatus", () => {
  test("init copies rules, ast-grep rules, sgconfig, hooks, CI, AGENTS.md, and manifest", () => {
    const target = createTempDir();

    const result = syncTarget({
      repoRoot: REPO_ROOT,
      targetDir: target,
      stacks: ["ts", "effect"],
      hooks: true,
      ci: true,
      github: true,
      templates: false,
      force: false,
      dryRun: false,
    });

    expect(result.manifest.stacks).toEqual(["core", "ts", "effect"]);
    expect(
      fs.existsSync(path.join(target, ".rules/core/git-butler.md")),
    ).toBe(true);
    expect(
      fs.existsSync(path.join(target, ".rules/core/github.md")),
    ).toBe(true);
    expect(
      fs.existsSync(path.join(target, ".rules/core/git-butler-skill/SKILL.md")),
    ).toBe(true);
    expect(
      fs.existsSync(
        path.join(
          target,
          ".rules/core/git-butler-skill/references/reference.md",
        ),
      ),
    ).toBe(true);
    expect(
      fs.existsSync(path.join(target, ".rules/typescript/rules.md")),
    ).toBe(true);
    expect(
      fs.existsSync(path.join(target, ".rules/effect-ts/rules.md")),
    ).toBe(true);
    expect(
      fs.existsSync(
        path.join(target, ".ast-grep/rules/effect-ts/no-raw-throw.yml"),
      ),
    ).toBe(true);
    expect(fs.existsSync(path.join(target, "sgconfig.yml"))).toBe(true);
    expect(fs.existsSync(path.join(target, ".githooks/commit-msg"))).toBe(true);
    expect(
      fs.existsSync(path.join(target, ".github/workflows/rules-governance.yml")),
    ).toBe(true);
    expect(
      fs.existsSync(path.join(target, ".github/workflows/release.yml")),
    ).toBe(true);
    expect(fs.existsSync(path.join(target, "CONTRIBUTING.md"))).toBe(true);
    expect(fs.existsSync(path.join(target, "SECURITY.md"))).toBe(true);
    expect(fs.existsSync(path.join(target, "CODE_OF_CONDUCT.md"))).toBe(true);
    expect(
      fs.existsSync(path.join(target, ".github/PULL_REQUEST_TEMPLATE.md")),
    ).toBe(true);
    expect(
      fs.existsSync(path.join(target, ".github/ISSUE_TEMPLATE/bug_report.yml")),
    ).toBe(true);
    expect(fs.existsSync(path.join(target, ".github/CODEOWNERS"))).toBe(true);
    expect(fs.existsSync(path.join(target, ".github/release.yml"))).toBe(true);
    expect(fs.existsSync(path.join(target, ".github/dependabot.yml"))).toBe(
      true,
    );
    expect(fs.existsSync(path.join(target, ".rules.json"))).toBe(true);

    const dependabot = fs.readFileSync(
      path.join(target, ".github/dependabot.yml"),
      "utf8",
    );
    expect(dependabot).toContain("package-ecosystem: github-actions");
    expect(dependabot).toContain("package-ecosystem: bun");
    expect(dependabot).not.toContain("package-ecosystem: gomod");

    const sgConfig = fs.readFileSync(path.join(target, "sgconfig.yml"), "utf8");
    expect(sgConfig).toContain(".ast-grep/rules/typescript");
    expect(sgConfig).toContain(".ast-grep/rules/effect-ts");

    const status = checkStatus(target, REPO_ROOT);
    const nonUpToDate = status.entries.filter(
      (e) => e.status !== "up-to-date" && e.status !== "generated",
    );
    expect(nonUpToDate).toEqual([]);
  });

  test("preserves user content in AGENTS.md across re-syncs", () => {
    const target = createTempDir();
    fs.writeFileSync(
      path.join(target, "AGENTS.md"),
      "# My App\n\nCustom project notes.\n",
      "utf8",
    );

    syncTarget({
      repoRoot: REPO_ROOT,
      targetDir: target,
      stacks: ["go"],
      hooks: false,
      ci: false,
      github: false,
      templates: false,
      force: false,
      dryRun: false,
    });

    const first = fs.readFileSync(path.join(target, "AGENTS.md"), "utf8");
    expect(first).toContain("Custom project notes.");
    expect(first).toContain("Go Rules");

    syncTarget({
      repoRoot: REPO_ROOT,
      targetDir: target,
      stacks: ["rust"],
      hooks: false,
      ci: false,
      github: false,
      templates: false,
      force: false,
      dryRun: false,
    });

    const second = fs.readFileSync(path.join(target, "AGENTS.md"), "utf8");
    expect(second).toContain("Custom project notes.");
    expect(second).toContain("Rust Rules");
    expect(second).not.toContain("Go Rules");
  });

  test("removes stale managed files when a stack is removed", () => {
    const target = createTempDir();

    syncTarget({
      repoRoot: REPO_ROOT,
      targetDir: target,
      stacks: ["go", "rust"],
      hooks: false,
      ci: false,
      github: false,
      templates: false,
      force: false,
      dryRun: false,
    });

    expect(
      fs.existsSync(path.join(target, ".ast-grep/rules/golang/no-panic.yml")),
    ).toBe(true);

    const resync = syncTarget({
      repoRoot: REPO_ROOT,
      targetDir: target,
      stacks: ["rust"],
      hooks: false,
      ci: false,
      github: false,
      templates: false,
      force: false,
      dryRun: false,
    });

    expect(resync.removedFiles).toContain(".rules/golang/rules.md");
    expect(
      fs.existsSync(path.join(target, ".ast-grep/rules/golang/no-panic.yml")),
    ).toBe(false);
    expect(
      fs.existsSync(path.join(target, ".ast-grep/rules/rust/no-unwrap.yml")),
    ).toBe(true);
  });

  test("checkStatus detects modified and missing managed files", () => {
    const target = createTempDir();

    syncTarget({
      repoRoot: REPO_ROOT,
      targetDir: target,
      stacks: ["ts"],
      hooks: false,
      ci: false,
      github: false,
      templates: false,
      force: false,
      dryRun: false,
    });

    fs.appendFileSync(
      path.join(target, ".rules/typescript/rules.md"),
      "\n# drift\n",
      "utf8",
    );
    fs.unlinkSync(path.join(target, ".rules/core/ci.md"));

    const status = checkStatus(target, REPO_ROOT);
    const byFile = new Map(status.entries.map((e) => [e.file, e.status]));

    expect(byFile.get(".rules/typescript/rules.md")).toBe("modified");
    expect(byFile.get(".rules/core/ci.md")).toBe("missing");
  });

  test("dryRun makes zero filesystem changes", () => {
    const target = createTempDir();

    const result = syncTarget({
      repoRoot: REPO_ROOT,
      targetDir: target,
      stacks: ["ts", "effect"],
      hooks: true,
      ci: true,
      github: true,
      templates: true,
      force: false,
      dryRun: true,
    });

    expect(result.operations.length).toBeGreaterThan(0);
    expect(fs.readdirSync(target)).toEqual([]);
  });

  test("buildDependabotConfig selects ecosystems matching stacks", () => {
    const config = buildDependabotConfig(["core", "go", "rust"]);
    expect(config).toContain("package-ecosystem: github-actions");
    expect(config).toContain("package-ecosystem: gomod");
    expect(config).toContain("package-ecosystem: cargo");
    expect(config).not.toContain("package-ecosystem: bun");
  });

  test("parseLinterChoice defaults to oxlint and supports biome", () => {
    expect(parseLinterChoice("")).toBe("oxlint");
    expect(parseLinterChoice("1")).toBe("oxlint");
    expect(parseLinterChoice("oxlint")).toBe("oxlint");
    expect(parseLinterChoice("2")).toBe("biome");
    expect(parseLinterChoice("biome")).toBe("biome");
    expect(() => parseLinterChoice("eslint")).toThrow("Invalid choice");
  });

  test("templates copy oxlint + oxfmt by default and biome when selected", () => {
    const oxlintTarget = createTempDir();
    const oxlintRes = syncTarget({
      repoRoot: REPO_ROOT,
      targetDir: oxlintTarget,
      stacks: ["ts"],
      tsLinter: "oxlint",
      hooks: false,
      ci: false,
      github: false,
      templates: true,
      force: false,
      dryRun: false,
    });
    expect(oxlintRes.manifest.tsLinter).toBe("oxlint");
    expect(fs.existsSync(path.join(oxlintTarget, ".oxlintrc.json"))).toBe(true);
    expect(fs.existsSync(path.join(oxlintTarget, ".oxfmtrc.json"))).toBe(true);
    expect(fs.existsSync(path.join(oxlintTarget, "biome.json"))).toBe(false);

    const biomeTarget = createTempDir();
    const biomeRes = syncTarget({
      repoRoot: REPO_ROOT,
      targetDir: biomeTarget,
      stacks: ["ts"],
      tsLinter: "biome",
      hooks: false,
      ci: false,
      github: false,
      templates: true,
      force: false,
      dryRun: false,
    });
    expect(biomeRes.manifest.tsLinter).toBe("biome");
    expect(fs.existsSync(path.join(biomeTarget, "biome.json"))).toBe(true);
    expect(fs.existsSync(path.join(biomeTarget, ".oxlintrc.json"))).toBe(false);
  });

  test("syncs all 5 agent adapters, stack-aware skills, and attribution guide", () => {
    const target = createTempDir();

    const result = syncTarget({
      repoRoot: REPO_ROOT,
      targetDir: target,
      stacks: ["ts", "effect", "rust"],
      agents: ["antigravity", "claude", "codex", "opencode", "pi"],
      hooks: false,
      ci: false,
      github: false,
      templates: false,
      force: false,
      dryRun: false,
    });

    expect(result.manifest.agents).toEqual([
      "antigravity",
      "claude",
      "codex",
      "opencode",
      "pi",
    ]);
    expect(fs.existsSync(path.join(target, ".rules/hooks/policy.ts"))).toBe(
      true,
    );
    expect(fs.existsSync(path.join(target, ".rules/hooks/guard.ts"))).toBe(
      true,
    );
    expect(fs.existsSync(path.join(target, ".agents/hooks.json"))).toBe(true);
    expect(fs.existsSync(path.join(target, ".claude/settings.json"))).toBe(
      true,
    );
    expect(fs.existsSync(path.join(target, "CLAUDE.md"))).toBe(true);
    expect(
      fs.existsSync(path.join(target, ".opencode/plugins/drktgh-rules.ts")),
    ).toBe(true);
    expect(
      fs.existsSync(path.join(target, ".pi/extensions/drktgh-rules.ts")),
    ).toBe(true);
    expect(
      fs.existsSync(path.join(target, ".agents/skills/gitbutler/SKILL.md")),
    ).toBe(true);
    expect(
      fs.existsSync(path.join(target, ".agents/skills/commit-craft/SKILL.md")),
    ).toBe(true);
    expect(
      fs.existsSync(path.join(target, ".agents/skills/effect-ts/SKILL.md")),
    ).toBe(true);
    expect(
      fs.existsSync(
        path.join(target, ".agents/skills/rust-standards/SKILL.md"),
      ),
    ).toBe(true);
    expect(
      fs.existsSync(path.join(target, ".agents/skills/go-standards/SKILL.md")),
    ).toBe(false);

    const agentsMd = fs.readFileSync(path.join(target, "AGENTS.md"), "utf8");
    expect(agentsMd).toContain("External Contributors & AI Attribution");
    expect(agentsMd).toContain("Assisted-by:");

    const status = checkStatus(target, REPO_ROOT);
    const nonUpToDate = status.entries.filter(
      (e) => e.status !== "up-to-date" && e.status !== "generated",
    );
    expect(nonUpToDate).toEqual([]);
  });

  test("agents: [] skips syncing agent hooks, adapters, and skills", () => {
    const target = createTempDir();

    syncTarget({
      repoRoot: REPO_ROOT,
      targetDir: target,
      stacks: ["core"],
      agents: [],
      hooks: false,
      ci: false,
      github: false,
      templates: false,
      force: false,
      dryRun: false,
    });

    expect(fs.existsSync(path.join(target, ".rules/hooks/guard.ts"))).toBe(
      false,
    );
    expect(fs.existsSync(path.join(target, ".agents/hooks.json"))).toBe(false);
    expect(fs.existsSync(path.join(target, ".claude/settings.json"))).toBe(
      false,
    );
  });

  test("generates starter .github/workflows/ci.yml wired to stack reusable workflows and respects skipIfExists", () => {
    expect(buildStarterCiWorkflow(["core"])).toBeUndefined();

    const target = createTempDir();
    syncTarget({
      repoRoot: REPO_ROOT,
      targetDir: target,
      stacks: ["ts", "go", "rust"],
      tsLinter: "biome",
      hooks: false,
      ci: true,
      github: false,
      templates: false,
      force: false,
      dryRun: false,
    });

    const ciPath = path.join(target, ".github/workflows/ci.yml");
    expect(fs.existsSync(ciPath)).toBe(true);
    const ciYaml = fs.readFileSync(ciPath, "utf8");
    expect(ciYaml).toContain("reusable-ts.yml@main");
    expect(ciYaml).toContain("ts_linter: biome");
    expect(ciYaml).toContain("reusable-go.yml@main");
    expect(ciYaml).toContain("reusable-rust.yml@main");

    // Consumer edits to ci.yml are preserved unless force: true
    fs.writeFileSync(ciPath, "# custom ci\n", "utf8");
    syncTarget({
      repoRoot: REPO_ROOT,
      targetDir: target,
      stacks: ["ts", "go", "rust"],
      tsLinter: "oxlint",
      hooks: false,
      ci: true,
      github: false,
      templates: false,
      force: false,
      dryRun: false,
    });
    expect(fs.readFileSync(ciPath, "utf8")).toBe("# custom ci\n");

    syncTarget({
      repoRoot: REPO_ROOT,
      targetDir: target,
      stacks: ["ts"],
      tsLinter: "oxlint",
      hooks: false,
      ci: true,
      github: false,
      templates: false,
      force: true,
      dryRun: false,
    });
    const forcedYaml = fs.readFileSync(ciPath, "utf8");
    expect(forcedYaml).toContain("reusable-ts.yml@main");
    expect(forcedYaml).not.toContain("ts_linter: biome");
    expect(forcedYaml).not.toContain("reusable-go.yml@main");
  });

  test("sync --force without --templates preserves existing starter templates", () => {
    const target = createTempDir();
    syncTarget({
      repoRoot: REPO_ROOT,
      targetDir: target,
      stacks: ["core"],
      hooks: false,
      ci: true,
      github: false,
      templates: true,
      force: false,
      dryRun: false,
    });

    const readmePath = path.join(target, "README.md");
    fs.writeFileSync(readmePath, "# Custom Consumer App\n", "utf8");

    syncTarget({
      repoRoot: REPO_ROOT,
      targetDir: target,
      stacks: ["core"],
      hooks: false,
      ci: true,
      github: false,
      templates: true,
      force: true,
      forceTemplates: false,
      dryRun: false,
    });

    expect(fs.readFileSync(readmePath, "utf8")).toBe("# Custom Consumer App\n");
  });

  test("consumer AGENTS.md managed block includes Day-2 sync and doctor hints", () => {
    const target = createTempDir();
    syncTarget({
      repoRoot: REPO_ROOT,
      targetDir: target,
      stacks: ["core"],
      hooks: false,
      ci: false,
      github: false,
      templates: false,
      force: false,
      dryRun: false,
    });

    const agentsMd = fs.readFileSync(path.join(target, "AGENTS.md"), "utf8");
    expect(agentsMd).toContain("### Updating & Verifying Standards");
    expect(agentsMd).toContain("bunx github:drktgh/rules sync");
    expect(agentsMd).toContain("bunx github:drktgh/rules doctor");
  });
});

describe("detectStacks", () => {
  test("detects stacks from repo manifests and falls back cleanly", () => {
    const emptyDir = createTempDir();
    expect(detectStacks(emptyDir)).toEqual(["core"]);

    const tsDir = createTempDir();
    fs.writeFileSync(
      path.join(tsDir, "package.json"),
      JSON.stringify({ name: "plain-ts", dependencies: { bun: "1.0.0" } }),
    );
    expect(detectStacks(tsDir)).toEqual(["core", "ts"]);

    const effectDir = createTempDir();
    fs.writeFileSync(
      path.join(effectDir, "package.json"),
      JSON.stringify({ name: "effect-app", dependencies: { effect: "^3.0.0" } }),
    );
    expect(detectStacks(effectDir)).toEqual(["core", "ts", "effect"]);

    const tsconfigDir = createTempDir();
    fs.writeFileSync(path.join(tsconfigDir, "tsconfig.json"), "{}");
    expect(detectStacks(tsconfigDir)).toEqual(["core", "ts"]);

    const goDir = createTempDir();
    fs.writeFileSync(path.join(goDir, "go.mod"), "module example.com/app\n");
    expect(detectStacks(goDir)).toEqual(["core", "go"]);

    const rustDir = createTempDir();
    fs.writeFileSync(path.join(rustDir, "Cargo.toml"), "[package]\nname = \"app\"\n");
    expect(detectStacks(rustDir)).toEqual(["core", "rust"]);

    const polyDir = createTempDir();
    fs.writeFileSync(
      path.join(polyDir, "package.json"),
      JSON.stringify({ devDependencies: { effect: "3.0.0" } }),
    );
    fs.writeFileSync(path.join(polyDir, "go.mod"), "module example.com/poly\n");
    fs.writeFileSync(path.join(polyDir, "Cargo.toml"), "[package]\nname = \"poly\"\n");
    expect(detectStacks(polyDir)).toEqual(["core", "ts", "effect", "go", "rust"]);

    const malformedDir = createTempDir();
    fs.writeFileSync(path.join(malformedDir, "package.json"), "{not-valid-json");
    expect(detectStacks(malformedDir)).toEqual(["core", "ts"]);
  });
});
