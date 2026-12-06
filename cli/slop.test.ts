import { describe, expect, test } from "bun:test";
import {
  SLOP_COMMENT_MARKER,
  type SlopInput,
  analyzePrSlop,
  formatSlopMarkdown,
  resolveRepoRole,
} from "./slop.ts";

function makeBaseInput(overrides: Partial<SlopInput> = {}): SlopInput {
  return {
    author: "alice",
    authorAssociation: "CONTRIBUTOR",
    prTitle: "fix(cli): handle empty input",
    prBody: "## Summary\n\nFixes edge case when input is empty.\n\nCloses #10\n",
    diff: [
      "diff --git a/src/index.ts b/src/index.ts",
      "+++ b/src/index.ts",
      "+export const empty = true;",
    ].join("\n"),
    changedFiles: ["src/index.ts", "src/index.test.ts"],
    commitMessages: ["fix(cli): handle empty input\n\nCloses #10"],
    labels: [],
    ...overrides,
  };
}

describe("resolveRepoRole", () => {
  test("maps trusted bots, owners, maintainers, and contributors", () => {
    expect(resolveRepoRole("dependabot[bot]", "CONTRIBUTOR")).toBe("bot");
    expect(resolveRepoRole("release-please[bot]", "NONE")).toBe("bot");
    expect(resolveRepoRole("drktgh", "OWNER")).toBe("owner");
    expect(resolveRepoRole("helper", "MEMBER")).toBe("maintainer");
    expect(resolveRepoRole("helper", "COLLABORATOR")).toBe("maintainer");
    expect(resolveRepoRole("alice", "FIRST_TIME_CONTRIBUTOR")).toBe(
      "contributor",
    );
    expect(resolveRepoRole("bob", "NONE")).toBe("contributor");
  });
});

describe("analyzePrSlop", () => {
  test("skips trusted bots", () => {
    const report = analyzePrSlop(
      makeBaseInput({
        author: "dependabot[bot]",
        authorAssociation: "CONTRIBUTOR",
      }),
    );
    expect(report.role).toBe("bot");
    expect(report.verdict).toBe("skipped");
    expect(report.shouldFail).toBe(false);
  });

  test("clean PR with honest Assisted-by or Generated-by disclosure scores 0", () => {
    for (const trailer of [
      "Assisted-by: Claude Code (Claude)",
      "Generated-by: Antigravity (Gemini)",
    ]) {
      const report = analyzePrSlop(
        makeBaseInput({
          prBody:
            "This comprehensive solution seamlessly improves everything.\n\nCloses #10\n",
          commitMessages: [`fix(cli): handle empty input\n\n${trailer}`],
        }),
      );
      expect(report.findings.map((f) => f.id)).toEqual([
        "ai-prose-and-comments",
      ]);
      expect(report.score).toBe(2);
      expect(report.verdict).toBe("clean");
      expect(report.shouldFail).toBe(false);
    }
  });

  test("flags checklist-test-mismatch, check-weakening, and tautological tests", () => {
    const report = analyzePrSlop(
      makeBaseInput({
        prBody: "- [x] Added or updated unit/integration tests\n",
        changedFiles: ["src/index.ts"],
        diff: [
          "diff --git a/src/index.ts b/src/index.ts",
          "+++ b/src/index.ts",
          "+// @ts-ignore",
          "+export const x = 1;",
        ].join("\n"),
      }),
    );

    expect(report.score).toBe(6);
    expect(report.verdict).toBe("high");
    expect(report.shouldFail).toBe(true);
    expect(report.labelsToAdd).toEqual(["needs-triage", "slop-review"]);
    expect(report.findings.map((f) => f.id)).toEqual([
      "checklist-test-mismatch",
      "check-weakening",
    ]);

    const tautReport = analyzePrSlop(
      makeBaseInput({
        changedFiles: ["src/foo.test.ts"],
        diff: [
          "diff --git a/src/foo.test.ts b/src/foo.test.ts",
          "+++ b/src/foo.test.ts",
          "+expect(true).toBe(true);",
        ].join("\n"),
      }),
    );
    expect(tautReport.findings.map((f) => f.id)).toContain("tautological-test");
  });

  test("flags drive-by bloat, AI prose/comments, and AI Co-authored-by / boilerplate", () => {
    const bigDiff = [
      "diff --git a/src/big.ts b/src/big.ts",
      "+++ b/src/big.ts",
      "+// Import dependencies",
      "+// Define helper",
      "+// Initialize state",
      ...Array.from({ length: 505 }, (_, i) => `+export const v${i} = ${i};`),
    ].join("\n");

    const report = analyzePrSlop(
      makeBaseInput({
        prBody:
          "This comprehensive solution seamlessly improves everything.\n\nGenerated with [Claude Code](https://claude.ai)",
        diff: bigDiff,
        changedFiles: ["src/big.ts"],
        commitMessages: [
          "feat(core): big change\n\nCo-authored-by: Claude <noreply@anthropic.com>",
        ],
      }),
    );

    expect(report.findings.map((f) => f.id)).toEqual([
      "drive-by-bloat",
      "ai-prose-and-comments",
      "ai-attribution-hygiene",
    ]);
    expect(report.score).toBe(6);
    expect(report.shouldFail).toBe(true);
  });

  test("respects slop-override label and keeps owner/maintainer advisory-only", () => {
    const baseHigh = {
      prBody: "- [x] Added or updated unit/integration tests\n",
      changedFiles: ["src/index.ts"],
      diff: "diff --git a/src/index.ts b/src/index.ts\n+++ b/src/index.ts\n+// @ts-ignore\n",
    };

    const overridden = analyzePrSlop(
      makeBaseInput({
        ...baseHigh,
        labels: ["slop-override"],
      }),
    );
    expect(overridden.score).toBe(6);
    expect(overridden.hasOverride).toBe(true);
    expect(overridden.shouldFail).toBe(false);

    const ownerReport = analyzePrSlop(
      makeBaseInput({
        ...baseHigh,
        author: "drktgh",
        authorAssociation: "OWNER",
      }),
    );
    expect(ownerReport.role).toBe("owner");
    expect(ownerReport.score).toBe(6);
    expect(ownerReport.shouldFail).toBe(false);

    const md = formatSlopMarkdown(ownerReport);
    expect(md).toContain(SLOP_COMMENT_MARKER);
    expect(md).toContain("Advisory notice only");
  });
});
