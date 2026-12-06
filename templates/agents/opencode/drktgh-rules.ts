import {
  detectHasBut,
  evaluateCommand,
  evaluateFileContent,
  evaluateFilePath,
  runAstGrepScan,
} from "../../.rules/hooks/policy.ts";

interface OpenCodeToolInput {
  readonly tool: string;
  readonly callID?: string;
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

function asString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function extractWritePayloads(args: Record<string, unknown>): readonly string[] {
  const chunks: string[] = [];
  for (const key of [
    "content",
    "newString",
    "newText",
    "replacement",
    "new_string",
    "patchText",
  ] as const) {
    const val = asString(args[key]);
    if (val !== undefined && val.length > 0) {
      chunks.push(val);
    }
  }
  const edits = args["edits"];
  if (Array.isArray(edits)) {
    for (const item of edits) {
      if (typeof item !== "object" || item === null) {
        continue;
      }
      const rec = item as Record<string, unknown>;
      for (const k of ["newString", "newText", "replacement", "new_string"] as const) {
        const val = asString(rec[k]);
        if (val !== undefined && val.length > 0) {
          chunks.push(val);
        }
      }
    }
  }
  return chunks;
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
        const decision = evaluateCommand(cmd, { hasBut: detectHasBut() });
        if (!decision.allow) {
          throw new Error(decision.reason);
        }
        return;
      }

      const isFileTool =
        input.tool === "read" ||
        input.tool === "write" ||
        input.tool === "edit" ||
        input.tool === "multiedit" ||
        input.tool === "patch";
      if (!isFileTool) {
        return;
      }

      const filePath =
        asString(args["filePath"]) ??
        asString(args["file_path"]) ??
        asString(args["path"]) ??
        "";
      if (filePath.length > 0) {
        const decision = evaluateFilePath(filePath);
        if (!decision.allow) {
          throw new Error(decision.reason);
        }
      }

      const isWrite =
        input.tool === "write" ||
        input.tool === "edit" ||
        input.tool === "multiedit" ||
        input.tool === "patch";
      if (isWrite) {
        for (const payload of extractWritePayloads(args)) {
          const contentDecision = evaluateFileContent(payload, filePath || undefined);
          if (!contentDecision.allow) {
            throw new Error(contentDecision.reason);
          }
        }
        if (filePath.length > 0) {
          editedPaths.set(input.callID ?? input.tool, filePath);
        }
      }
    },

    "tool.execute.after": async (input, output) => {
      const isWrite =
        input.tool === "write" ||
        input.tool === "edit" ||
        input.tool === "multiedit" ||
        input.tool === "patch";
      if (!isWrite) {
        return;
      }
      const key = input.callID ?? input.tool;
      const targetFile = editedPaths.get(key);
      editedPaths.delete(key);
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
