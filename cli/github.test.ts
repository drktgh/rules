import { describe, expect, test } from "bun:test";
import {
  type CommandRunner,
  STANDARD_LABELS,
  applyGitHubGovernance,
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
