import { spawnSync } from "node:child_process";
import {
  evaluateCommand,
  evaluateFileContent,
  evaluateFilePath,
  runAstGrepScan,
} from "../../.rules/hooks/policy.ts";

interface PiToolCallEvent {
  readonly toolName: string;
  readonly input: Record<string, unknown>;
}

interface PiToolResultEvent {
  readonly toolName: string;
  readonly input: Record<string, unknown>;
}

interface PiContext {
  readonly cwd?: string;
}

interface PiExtensionApi {
  readonly on: (
    event: string,
    handler: (
      event: PiToolCallEvent & PiToolResultEvent,
      ctx: PiContext,
    ) => Promise<unknown> | unknown,
  ) => void;
}

function hasButCli(): boolean {
  return spawnSync("which", ["but"], { encoding: "utf8" }).status === 0;
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

export default function drktghRulesExtension(pi: PiExtensionApi): void {
  pi.on("tool_call", (event) => {
    if (event.toolName === "bash") {
      const cmd = asString(event.input["command"]) ?? "";
      const decision = evaluateCommand(cmd, { hasBut: hasButCli() });
      if (!decision.allow) {
        return { block: true, reason: decision.reason };
      }
      return undefined;
    }

    if (
      event.toolName === "read" ||
      event.toolName === "write" ||
      event.toolName === "edit"
    ) {
      const filePath =
        asString(event.input["path"]) ?? asString(event.input["file_path"]) ?? "";
      if (filePath.length > 0) {
        const decision = evaluateFilePath(filePath);
        if (!decision.allow) {
          return { block: true, reason: decision.reason };
        }
      }
      if (event.toolName === "write" || event.toolName === "edit") {
        for (const key of [
          "content",
          "newString",
          "newText",
          "replacement",
          "new_string",
        ] as const) {
          const text = asString(event.input[key]);
          if (text !== undefined && text.length > 0) {
            const contentDecision = evaluateFileContent(text, filePath);
            if (!contentDecision.allow) {
              return { block: true, reason: contentDecision.reason };
            }
          }
        }
      }
    }

    return undefined;
  });

  pi.on("tool_result", (event, ctx) => {
    if (event.toolName !== "write" && event.toolName !== "edit") {
      return undefined;
    }
    const filePath =
      asString(event.input["path"]) ?? asString(event.input["file_path"]) ?? "";
    if (filePath.length === 0) {
      return undefined;
    }
    const repoRoot = ctx.cwd ?? process.cwd();
    const scan = runAstGrepScan(repoRoot, filePath);
    if (!scan.ok) {
      return {
        details: {
          astGrepViolations: scan.output,
        },
      };
    }
    return undefined;
  });
}
