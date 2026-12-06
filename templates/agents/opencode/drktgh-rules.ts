import { spawnSync } from "node:child_process";
import {
  evaluateCommand,
  evaluateFileContent,
  evaluateFilePath,
  runAstGrepScan,
} from "../../.rules/hooks/policy.ts";

interface OpenCodeToolInput {
  readonly tool: string;
}

interface OpenCodeBeforeOutput {
  readonly args?: Record<string, unknown>;
}

interface OpenCodeAfterOutput {
  output?: string;
}

interface OpenCodeContext {
  readonly directory?: string;
  readonly worktree?: string;
}

function hasButCli(): boolean {
  return spawnSync("which", ["but"], { encoding: "utf8" }).status === 0;
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

export default async function DrktghRulesPlugin(ctx: OpenCodeContext): Promise<{
  readonly "tool.execute.before": (
    input: OpenCodeToolInput,
    output: OpenCodeBeforeOutput,
  ) => Promise<void>;
  readonly "tool.execute.after": (
    input: OpenCodeToolInput,
    output: OpenCodeAfterOutput,
  ) => Promise<void>;
}> {
  const repoRoot = ctx.worktree ?? ctx.directory ?? process.cwd();
  const editedPaths = new Map<string, string>();

  return {
    "tool.execute.before": async (input, output) => {
      const args = output.args ?? {};
      if (input.tool === "bash") {
        const cmd = asString(args["command"]) ?? "";
        const decision = evaluateCommand(cmd, { hasBut: hasButCli() });
        if (!decision.allow) {
          throw new Error(decision.reason);
        }
        return;
      }

      if (input.tool === "read" || input.tool === "write" || input.tool === "edit") {
        const filePath = asString(args["filePath"]) ?? asString(args["path"]) ?? "";
        if (filePath.length > 0) {
          const decision = evaluateFilePath(filePath);
          if (!decision.allow) {
            throw new Error(decision.reason);
          }
          if (input.tool === "write" || input.tool === "edit") {
            for (const key of [
              "content",
              "newString",
              "newText",
              "replacement",
              "new_string",
            ] as const) {
              const text = asString(args[key]);
              if (text !== undefined && text.length > 0) {
                const contentDecision = evaluateFileContent(text, filePath);
                if (!contentDecision.allow) {
                  throw new Error(contentDecision.reason);
                }
              }
            }
            editedPaths.set(input.tool, filePath);
          }
        }
      }
    },

    "tool.execute.after": async (input, output) => {
      if (input.tool !== "write" && input.tool !== "edit") {
        return;
      }
      const targetFile = editedPaths.get(input.tool);
      editedPaths.delete(input.tool);
      if (targetFile === undefined) {
        return;
      }
      const scan = runAstGrepScan(repoRoot, targetFile);
      if (!scan.ok) {
        const notice = `\n[drktgh/rules] ast-grep violations detected:\n${scan.output}`;
        output.output = `${output.output ?? ""}${notice}`;
      }
    },
  };
}
