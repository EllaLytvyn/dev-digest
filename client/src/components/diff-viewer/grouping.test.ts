import { describe, it, expect } from "vitest";
import type { SmartDiff } from "@devdigest/shared";
import type { PrFile } from "@/lib/types";
import { findingPaths, groupFiles } from "./grouping";

const pf = (path: string) => ({ path, additions: 1, deletions: 0, patch: "" }) as PrFile;
const sf = (path: string, lines: number[] = []) => ({
  path,
  additions: 1,
  deletions: 0,
  finding_lines: lines,
});

const SD: SmartDiff = {
  groups: [
    { role: "docs", files: [sf("README.md")] },
    { role: "core", files: [sf("src/b.ts", [1, 2, 3]), sf("src/a.ts")] },
    { role: "tests", files: [sf("src/a.test.ts")] },
  ],
  split_suggestion: { too_big: false, total_lines: 4, proposed_splits: [] },
};

describe("groupFiles", () => {
  const files = ["README.md", "src/b.ts", "src/a.ts", "src/a.test.ts", "lost.txt"].map(pf);
  const groups = groupFiles(SD, files);

  it("returns all five groups in display order, empty ones too", () => {
    expect(groups.map((g) => [g.role, g.files.length])).toEqual([
      ["core", 3],
      ["tests", 1],
      ["wiring", 0],
      ["docs", 1],
      ["boilerplate", 0],
    ]);
  });

  it("keeps input order within a group and puts files missing from smart-diff into core", () => {
    expect(groups[0]!.files.map((f) => f.path)).toEqual(["src/b.ts", "src/a.ts", "lost.txt"]);
  });

  it("counts files with findings, not finding lines", () => {
    expect(groups[0]!.filesWithFindings).toBe(1);
    expect(groups[1]!.filesWithFindings).toBe(0);
    expect(findingPaths(SD)).toEqual(new Set(["src/b.ts"]));
  });
});
