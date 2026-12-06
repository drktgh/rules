import { spawnSync } from "node:child_process";
import { afterEach, describe, expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const REPO_ROOT = path.resolve(import.meta.dir, "..");
const tempDirs: string[] = [];

function createTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rules-docs-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0, tempDirs.length)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function walkFiles(dir: string, exts: readonly string[]): readonly string[] {
  if (!fs.existsSync(dir)) {
    return [];
  }
  const results: string[] = [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    if (entry.name === "node_modules" || entry.name === ".git") {
      continue;
    }
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(abs, exts));
    } else if (entry.isFile() && exts.some((ext) => entry.name.endsWith(ext))) {
      results.push(abs);
    }
  }
  return results;
}

function stripFencedCodeBlocks(markdown: string): string {
  const lines = markdown.split("\n");
  const out: string[] = [];
  let fenceLen = 0;

  for (const line of lines) {
    const match = /^(`{3,})/.exec(line.trimStart());
    if (match !== null) {
      const ticks = match[1]?.length ?? 0;
      if (fenceLen === 0) {
        fenceLen = ticks;
        continue;
      }
      if (ticks >= fenceLen && line.trim() === "`".repeat(ticks)) {
        fenceLen = 0;
        continue;
      }
    }
    if (fenceLen === 0) {
      out.push(line);
    }
  }
  return out.join("\n");
}

interface CodeBlock {
  readonly section: "Good" | "Bad";
  readonly lang: string;
  readonly code: string;
}

function extractGoodBadBlocks(markdown: string): readonly CodeBlock[] {
  const lines = markdown.split("\n");
  const blocks: CodeBlock[] = [];
  let section: "Good" | "Bad" | undefined;
  let fenceLen = 0;
  let blockLang = "";
  let buffer: string[] = [];

  for (const line of lines) {
    if (fenceLen === 0) {
      if (/^###\s+Good\b/.test(line)) {
        section = "Good";
        continue;
      }
      if (/^###\s+Bad\b/.test(line)) {
        section = "Bad";
        continue;
      }
      if (/^##\s+/.test(line)) {
        section = undefined;
        continue;
      }
      if (/^###\s+/.test(line)) {
        section = undefined;
        continue;
      }
      const openMatch = /^(`{3,})(\S*)/.exec(line.trimStart());
      if (openMatch !== null && section !== undefined) {
        fenceLen = openMatch[1]?.length ?? 3;
        blockLang = openMatch[2] ?? "";
        buffer = [];
      }
    } else {
      const closeMatch = /^(`{3,})\s*$/.exec(line.trim());
      if (closeMatch !== null && (closeMatch[1]?.length ?? 0) >= fenceLen) {
        blocks.push({
          section: section ?? "Good",
          lang: blockLang,
          code: buffer.join("\n"),
        });
        fenceLen = 0;
        blockLang = "";
        buffer = [];
      } else {
        buffer.push(line);
      }
    }
  }

  return blocks;
}

describe("Markdown relative links", () => {
  test("every relative Markdown link resolves to an existing file", () => {
    const mdFiles = [
      ...["AGENTS.md", "README.md", "CONTRIBUTING.md", "SECURITY.md", "CODE_OF_CONDUCT.md"]
        .map((f) => path.join(REPO_ROOT, f))
        .filter((p) => fs.existsSync(p)),
      ...walkFiles(path.join(REPO_ROOT, "rules"), [".md"]),
      ...walkFiles(path.join(REPO_ROOT, "skills"), [".md"]),
      ...walkFiles(path.join(REPO_ROOT, "templates"), [".md"]),
      ...walkFiles(path.join(REPO_ROOT, ".github"), [".md"]),
    ];

    const broken: string[] = [];
    const linkPattern = /!?\[[^\]]*\]\(([^)]+)\)/g;

    for (const filePath of mdFiles) {
      const relFile = path.relative(REPO_ROOT, filePath);
      const isTemplateOrSkill =
        relFile.startsWith("templates/") || relFile.startsWith("skills/");
      const raw = fs.readFileSync(filePath, "utf8");
      const prose = stripFencedCodeBlocks(raw);

      for (const match of prose.matchAll(linkPattern)) {
        const rawTarget = (match[1] ?? "").trim();
        const target = rawTarget.split(/\s+/)[0] ?? "";
        if (
          target.length === 0 ||
          target.startsWith("http://") ||
          target.startsWith("https://") ||
          target.startsWith("mailto:") ||
          target.startsWith("#")
        ) {
          continue;
        }
        if (
          isTemplateOrSkill &&
          (target.startsWith(".rules/") ||
            target.startsWith(".agents/") ||
            target === "LICENSE")
        ) {
          continue;
        }
        const withoutAnchor = target.split("#")[0] ?? "";
        if (withoutAnchor.length === 0) {
          continue;
        }
        const resolved = path.resolve(path.dirname(filePath), withoutAnchor);
        if (!fs.existsSync(resolved)) {
          broken.push(`${relFile} -> ${target}`);
        }
      }
    }

    expect(broken).toEqual([]);
  });
});

describe("JSON config validity", () => {
  test("all root, agent, and template JSON files parse cleanly", () => {
    const jsonFiles = [
      "package.json",
      "tsconfig.json",
      "release-please-config.json",
      ".release-please-manifest.json",
      ".agents/hooks.json",
    ]
      .map((f) => path.join(REPO_ROOT, f))
      .concat(walkFiles(path.join(REPO_ROOT, "templates"), [".json"]));

    expect(jsonFiles.length).toBeGreaterThan(5);
    for (const filePath of jsonFiles) {
      const raw = fs.readFileSync(filePath, "utf8");
      expect(() => JSON.parse(raw)).not.toThrow();
    }
  });
});

interface LangExampleSuite {
  readonly docRel: string;
  readonly ext: string;
  readonly ruleDirs: readonly string[];
  readonly prefix?: string;
}

const LANG_SUITES: readonly LangExampleSuite[] = [
  {
    docRel: "rules/typescript/rules.md",
    ext: ".ts",
    ruleDirs: ["ast-grep/rules/typescript"],
  },
  {
    docRel: "rules/effect-ts/rules.md",
    ext: ".ts",
    ruleDirs: ["ast-grep/rules/typescript", "ast-grep/rules/effect-ts"],
  },
  {
    docRel: "rules/golang/rules.md",
    ext: ".go",
    ruleDirs: ["ast-grep/rules/golang"],
    prefix: "package example\n",
  },
  {
    docRel: "rules/rust/rules.md",
    ext: ".rs",
    ruleDirs: ["ast-grep/rules/rust"],
  },
];

describe("Executable Good vs Bad language examples", () => {
  for (const suite of LANG_SUITES) {
    test(`${suite.docRel} Good examples pass and Bad examples fail ast-grep`, () => {
      const md = fs.readFileSync(path.join(REPO_ROOT, suite.docRel), "utf8");
      const blocks = extractGoodBadBlocks(md);
      const goodBlocks = blocks.filter((b) => b.section === "Good");
      const badBlocks = blocks.filter((b) => b.section === "Bad");

      expect(goodBlocks.length).toBeGreaterThan(0);
      expect(badBlocks.length).toBeGreaterThan(0);

      const tmpDir = createTempDir();
      const sgConfig = [
        "ruleDirs:",
        ...suite.ruleDirs.map((d) => `  - ${path.join(REPO_ROOT, d)}`),
      ].join("\n");
      const sgPath = path.join(tmpDir, "sgconfig.yml");
      fs.writeFileSync(sgPath, `${sgConfig}\n`);

      for (let i = 0; i < goodBlocks.length; i += 1) {
        const block = goodBlocks[i];
        if (block === undefined) {
          continue;
        }
        const sample = path.join(tmpDir, `good_${i}${suite.ext}`);
        const content = `${suite.prefix ?? ""}${block.code}\n`;
        fs.writeFileSync(sample, content);
        const res = spawnSync(
          "ast-grep",
          ["scan", "-c", sgPath, "--error", sample],
          { encoding: "utf8" },
        );
        expect(res.status).toBe(0);
      }

      for (let i = 0; i < badBlocks.length; i += 1) {
        const block = badBlocks[i];
        if (block === undefined) {
          continue;
        }
        const sample = path.join(tmpDir, `bad_${i}${suite.ext}`);
        const content = `${suite.prefix ?? ""}${block.code}\n`;
        fs.writeFileSync(sample, content);
        const res = spawnSync(
          "ast-grep",
          ["scan", "-c", sgPath, "--error", sample],
          { encoding: "utf8" },
        );
        expect(res.error).toBeUndefined();
        expect(res.status).toBe(1);
      }
    });
  }
});

describe("Executable commit-msg examples", () => {
  test("rules/core/commits.md Good and structural Bad examples match .githooks/commit-msg", () => {
    const md = fs.readFileSync(
      path.join(REPO_ROOT, "rules/core/commits.md"),
      "utf8",
    );
    const blocks = extractGoodBadBlocks(md);
    const goodBlocks = blocks.filter((b) => b.section === "Good");
    const badBlocks = blocks.filter((b) => b.section === "Bad");

    expect(goodBlocks.length).toBeGreaterThanOrEqual(4);
    expect(badBlocks.length).toBeGreaterThanOrEqual(1);

    const tmpDir = createTempDir();
    const hookPath = path.join(REPO_ROOT, ".githooks/commit-msg");

    for (let i = 0; i < goodBlocks.length; i += 1) {
      const block = goodBlocks[i];
      if (block === undefined) {
        continue;
      }
      const msgFile = path.join(tmpDir, `good_${i}.txt`);
      fs.writeFileSync(msgFile, `${block.code}\n`);
      const res = spawnSync(hookPath, [msgFile], { encoding: "utf8" });
      expect(res.status).toBe(0);
    }

    const badRaw = badBlocks.map((b) => b.code).join("\n");
    const badCases = badRaw
      .split(/(?=^# Fails )/m)
      .map((s) => s.trim())
      .filter((s) => s.startsWith("# Fails hook:"));

    expect(badCases.length).toBe(5);
    for (let i = 0; i < badCases.length; i += 1) {
      const msgCase = badCases[i];
      if (msgCase === undefined) {
        continue;
      }
      const msgFile = path.join(tmpDir, `bad_${i}.txt`);
      fs.writeFileSync(msgFile, `${msgCase}\n`);
      const res = spawnSync(hookPath, [msgFile], { encoding: "utf8" });
      expect(res.error).toBeUndefined();
      expect(res.status).not.toBe(0);
    }
  });
});

describe("ast-grep auto-fix rewrites", () => {
  test("ts/no-ts-ignore and rust/no-log-crate-use-tracing produce exact expected replacements", () => {
    const tsRule = path.join(REPO_ROOT, "ast-grep/rules/typescript/no-ts-ignore.yml");
    const tsRes = spawnSync(
      "ast-grep",
      ["scan", "--stdin", "-r", tsRule, "--json=compact"],
      {
        input: "// Do not use @ts-ignore\n// @ts-ignore legacy\n",
        encoding: "utf8",
      },
    );
    expect(tsRes.status).toBe(1);
    const tsMatches = JSON.parse(tsRes.stdout) as { readonly replacement?: string }[];
    expect(tsMatches).toHaveLength(1);
    expect(tsMatches[0]?.replacement).toBe("// @ts-expect-error legacy");

    const rustRule = path.join(
      REPO_ROOT,
      "ast-grep/rules/rust/no-log-crate-use-tracing.yml",
    );
    const rustRes = spawnSync(
      "ast-grep",
      ["scan", "--stdin", "-r", rustRule, "--json=compact"],
      {
        input: 'fn f() { log::warn!["low"]; }\n',
        encoding: "utf8",
      },
    );
    expect(rustRes.status).toBe(1);
    const rustMatches = JSON.parse(rustRes.stdout) as { readonly replacement?: string }[];
    expect(rustMatches).toHaveLength(1);
    expect(rustMatches[0]?.replacement).toBe('tracing::warn!["low"]');
  });
});
