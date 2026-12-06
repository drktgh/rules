import fs from "node:fs";
import path from "node:path";

export interface DogfoodMapping {
  readonly source: string;
  readonly target: string;
  readonly mode?: number;
}

const STATIC_DOGFOOD_MAPPINGS: readonly DogfoodMapping[] = [
  {
    source: "agents/hooks/policy.ts",
    target: ".rules/hooks/policy.ts",
    mode: 0o644,
  },
  {
    source: "agents/hooks/guard.ts",
    target: ".rules/hooks/guard.ts",
    mode: 0o755,
  },
  {
    source: "templates/agents/antigravity/hooks.json",
    target: ".agents/hooks.json",
  },
  {
    source: "skills/commit-craft/SKILL.md",
    target: ".agents/skills/commit-craft/SKILL.md",
  },
  {
    source: "skills/github-governance/SKILL.md",
    target: ".agents/skills/github-governance/SKILL.md",
  },
  {
    source: "templates/github/SECURITY.md",
    target: "SECURITY.md",
  },
  {
    source: "templates/github/CODE_OF_CONDUCT.md",
    target: "CODE_OF_CONDUCT.md",
  },
  {
    source: "templates/github/PULL_REQUEST_TEMPLATE.md",
    target: ".github/PULL_REQUEST_TEMPLATE.md",
  },
  {
    source: "templates/github/ISSUE_TEMPLATE/bug_report.yml",
    target: ".github/ISSUE_TEMPLATE/bug_report.yml",
  },
  {
    source: "templates/github/ISSUE_TEMPLATE/feature_request.yml",
    target: ".github/ISSUE_TEMPLATE/feature_request.yml",
  },
  {
    source: "templates/github/ISSUE_TEMPLATE/task.yml",
    target: ".github/ISSUE_TEMPLATE/task.yml",
  },
  {
    source: "templates/github/ISSUE_TEMPLATE/config.yml",
    target: ".github/ISSUE_TEMPLATE/config.yml",
  },
  {
    source: "templates/github/CODEOWNERS",
    target: ".github/CODEOWNERS",
  },
  {
    source: "templates/github/release.yml",
    target: ".github/release.yml",
  },
  {
    source: "templates/github/SUPPORT.md",
    target: ".github/SUPPORT.md",
  },
];

function listFilesRecursive(dirPath: string): readonly string[] {
  if (!fs.existsSync(dirPath)) {
    return [];
  }
  const results: string[] = [];
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    const abs = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      for (const nested of listFilesRecursive(abs)) {
        results.push(path.posix.join(entry.name, nested));
      }
    } else if (entry.isFile()) {
      results.push(entry.name);
    }
  }
  return results;
}

/**
 * Resolves all canonical-source to dogfooded-copy mappings inside `drktgh/rules`.
 */
export function resolveDogfoodMappings(
  repoRoot: string,
): readonly DogfoodMapping[] {
  const mappings: DogfoodMapping[] = [...STATIC_DOGFOOD_MAPPINGS];

  const skillRoot = path.join(repoRoot, "rules", "core", "git-butler-skill");
  for (const rel of listFilesRecursive(skillRoot)) {
    mappings.push({
      source: path.posix.join("rules", "core", "git-butler-skill", rel),
      target: path.posix.join(".agents", "skills", "gitbutler", rel),
    });
  }

  return mappings;
}

/**
 * Refreshes every missing or drifted dogfooded file from its canonical source.
 * Returns the list of target paths that were updated.
 */
export function syncDogfoodFiles(repoRoot: string): readonly string[] {
  const updated: string[] = [];

  for (const mapping of resolveDogfoodMappings(repoRoot)) {
    const absSrc = path.join(repoRoot, mapping.source);
    const absDst = path.join(repoRoot, mapping.target);
    const srcContent = fs.readFileSync(absSrc, "utf8");
    const dstContent = fs.existsSync(absDst)
      ? fs.readFileSync(absDst, "utf8")
      : undefined;

    if (dstContent !== srcContent) {
      fs.mkdirSync(path.dirname(absDst), { recursive: true });
      fs.writeFileSync(absDst, srcContent, "utf8");
      if (mapping.mode !== undefined) {
        fs.chmodSync(absDst, mapping.mode);
      }
      updated.push(mapping.target);
    } else if (
      mapping.mode !== undefined &&
      (fs.statSync(absDst).mode & 0o777) !== mapping.mode
    ) {
      fs.chmodSync(absDst, mapping.mode);
      updated.push(mapping.target);
    }
  }

  return updated;
}

if (import.meta.main) {
  const repoRoot = path.resolve(import.meta.dir, "..");
  const updated = syncDogfoodFiles(repoRoot);
  if (updated.length === 0) {
    process.stdout.write("All dogfooded files are already up to date.\n");
  } else {
    process.stdout.write(
      `Synced ${updated.length} dogfooded file(s):\n${updated.map((f) => `  - ${f}`).join("\n")}\n`,
    );
  }
}
