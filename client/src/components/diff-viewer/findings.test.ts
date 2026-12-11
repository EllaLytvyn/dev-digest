import { describe, it, expect } from "vitest";
import type { FindingRecord } from "@devdigest/shared";
import { findingKey, partitionFindings, topSeverity } from "./findings";

const f = (id: string, severity: string, line: number) =>
  ({ id, severity, start_line: line, end_line: line, file: "a.ts" }) as FindingRecord;

describe("diff-viewer findings helpers", () => {
  it("findingKey uses the RIGHT side", () => {
    expect(findingKey(f("x", "WARNING", 7))).toBe("RIGHT:7");
  });

  it("partitionFindings splits anchored and outside-the-diff findings", () => {
    const a = f("a", "WARNING", 3);
    const b = f("b", "CRITICAL", 3);
    const c = f("c", "WARNING", 99);
    const { matched, outside } = partitionFindings([a, b, c], new Set(["RIGHT:3"]));
    expect(matched.get("RIGHT:3")).toEqual([a, b]);
    expect(outside).toEqual([c]);
  });

  it("topSeverity picks the most severe", () => {
    expect(topSeverity([f("a", "SUGGESTION", 1), f("b", "CRITICAL", 1), f("c", "WARNING", 1)])).toBe("CRITICAL");
    expect(topSeverity([f("a", "SUGGESTION", 1), f("b", "WARNING", 1)])).toBe("WARNING");
  });
});
