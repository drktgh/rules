import { describe, expect, test } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import { resolveDogfoodMappings } from "../cli/dogfood.ts";

const REPO_ROOT = path.resolve(import.meta.dir, "..");

describe("dogfood parity", () => {
  test("all dogfooded copies match their canonical source byte-for-byte", () => {
    const mappings = resolveDogfoodMappings(REPO_ROOT);
    expect(mappings.length).toBeGreaterThan(10);

    const mismatches: string[] = [];
    for (const mapping of mappings) {
      const absSrc = path.join(REPO_ROOT, mapping.source);
      const absDst = path.join(REPO_ROOT, mapping.target);
      expect(fs.existsSync(absSrc)).toBe(true);

      if (!fs.existsSync(absDst)) {
        mismatches.push(`${mapping.target} (missing; source: ${mapping.source})`);
        continue;
      }

      const srcContent = fs.readFileSync(absSrc, "utf8");
      const dstContent = fs.readFileSync(absDst, "utf8");
      if (srcContent !== dstContent) {
        mismatches.push(
          `${mapping.target} differs from ${mapping.source} — run "bun run dogfood:sync"`,
        );
      }
    }

    expect(mismatches).toEqual([]);
  });
});
