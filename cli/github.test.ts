import { describe, expect, test } from "bun:test";
import {
  type CommandRunner,
  STANDARD_LABELS,
  applyGitHubGovernance,
  auditGitHubGovernance,
  buildMainRulesetPayload,
  buildTagRulesetPayload,
} from "./github.ts";

interface RecordedCall {
  readonly args: readonly string[];
  readonly stdin?: string;
}

describe("github governance payloads", () => {
  test("buildMainRulesetPayload includes admin bypass, linear history, and status checks", () => {
    const payload = buildMainRulesetPayload(["ci / check"]);
    expect(payload.name).toBe("protect-main");
    expect(payload.target).toBe("branch");
    expect(payload.bypass_actors?.[0]?.actor_id).toBe(5);
    expect(payload.conditions.ref_name.include).toEqual(["~DEFAULT_BRANCH"]);
    expect(payload.rules.some((r) => r["type"] === "required_linear_history")).toBe(
      true,
    );
    expect(payload.rules.some((r) => r["type"] === "required_status_checks")).toBe(
      true,
    );
  });

  test("buildTagRulesetPayload protects SemVer v* tags", () => {
    const payload = buildTagRulesetPayload();
    expect(payload.name).toBe("protect-semver-tags");
    expect(payload.target).toBe("tag");
    expect(payload.conditions.ref_name.include).toEqual(["refs/tags/v*"]);
  });
});

describe("applyGitHubGovernance", () => {
  test("dryRun executes zero mutations", () => {
    const calls: RecordedCall[] = [];
    const runner: CommandRunner = (args, stdin) => {
      calls.push(stdin !== undefined ? { args, stdin } : { args });
      return { status: 0, stdout: "", stderr: "" };
    };

    const result = applyGitHubGovernance({
      repo: "drktgh/rules",
      dryRun: true,
      runner,
    });

    expect(calls).toEqual([]);
    expect(result.repo).toBe("drktgh/rules");
    expect(result.steps.every((s) => s.status === "planned")).toBe(true);
    expect(result.steps.length).toBe(5 + STANDARD_LABELS.length + 2);
  });

  test("creates missing rulesets via POST and updates existing ones via PUT", () => {
    const calls: RecordedCall[] = [];
    const runner: CommandRunner = (args, stdin) => {
      calls.push(stdin !== undefined ? { args, stdin } : { args });
      if (args[0] === "api" && args[1] === "repos/drktgh/rules/rulesets") {
        return {
          status: 0,
          stdout: JSON.stringify([{ id: 42, name: "protect-main" }]),
          stderr: "",
        };
      }
      return { status: 0, stdout: "", stderr: "" };
    };

    const result = applyGitHubGovernance({
      repo: "drktgh/rules",
      requiredChecks: ["CI / Test"],
      dryRun: false,
      runner,
    });

    expect(result.steps.every((s) => s.status === "applied")).toBe(true);

    const rulesetCalls = calls.filter(
      (c) =>
        c.args[0] === "api" &&
        c.args[1] === "--method" &&
        (c.args[3]?.startsWith("repos/drktgh/rules/rulesets") ?? false),
    );
    expect(rulesetCalls.length).toBe(2);
    expect(rulesetCalls[0]?.args[2]).toBe("PUT");
    expect(rulesetCalls[0]?.args[3]).toBe("repos/drktgh/rules/rulesets/42");
    expect(rulesetCalls[1]?.args[2]).toBe("POST");
    expect(rulesetCalls[1]?.args[3]).toBe("repos/drktgh/rules/rulesets");
  });
});

describe("auditGitHubGovernance", () => {
  test("passes when repo settings, permissions, alerts, labels, and rulesets conform", () => {
    const runner: CommandRunner = (args) => {
      const joined = args.join(" ");
      if (joined === "api repos/drktgh/rules") {
        return {
          status: 0,
          stdout: JSON.stringify({
            allow_squash_merge: true,
            allow_merge_commit: false,
            allow_rebase_merge: false,
            squash_merge_commit_title: "PR_TITLE",
            squash_merge_commit_message: "PR_BODY",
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

    const audit = auditGitHubGovernance({ repo: "drktgh/rules", runner });
    expect(audit.repo).toBe("drktgh/rules");
    expect(audit.checks).toHaveLength(5);
    expect(audit.checks.every((c) => c.status === "pass")).toBe(true);
  });

  test("flags drifted settings, missing labels, disabled alerts, and missing rulesets", () => {
    const runner: CommandRunner = (args) => {
      const joined = args.join(" ");
      if (joined === "api repos/drktgh/rules") {
        return {
          status: 0,
          stdout: JSON.stringify({
            allow_squash_merge: true,
            allow_merge_commit: true,
            allow_rebase_merge: false,
            squash_merge_commit_title: "PR_TITLE",
            squash_merge_commit_message: "PR_BODY",
            delete_branch_on_merge: false,
            allow_auto_merge: true,
            has_wiki: true,
          }),
          stderr: "",
        };
      }
      if (joined === "api repos/drktgh/rules/actions/permissions/workflow") {
        return {
          status: 0,
          stdout: JSON.stringify({
            default_workflow_permissions: "write",
            can_approve_pull_request_reviews: false,
          }),
          stderr: "",
        };
      }
      if (joined === "api repos/drktgh/rules/vulnerability-alerts") {
        return { status: 1, stdout: "", stderr: "HTTP 404" };
      }
      if (joined.startsWith("label list ")) {
        return {
          status: 0,
          stdout: JSON.stringify([{ name: "feat" }]),
          stderr: "",
        };
      }
      if (joined === "api repos/drktgh/rules/rulesets") {
        return {
          status: 0,
          stdout: JSON.stringify([{ id: 1, name: "protect-main", enforcement: "disabled" }]),
          stderr: "",
        };
      }
      return { status: 1, stdout: "", stderr: "unexpected" };
    };

    const audit = auditGitHubGovernance({ repo: "drktgh/rules", runner });
    expect(audit.checks.every((c) => c.status === "fail")).toBe(true);
    expect(
      audit.checks.every((c) =>
        (c.remediation ?? "").includes("rules github apply --repo drktgh/rules"),
      ),
    ).toBe(true);
  });
});
