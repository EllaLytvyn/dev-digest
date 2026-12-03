import { describe, it, expect } from "vitest";
import {
  acceptColor,
  approxTokens,
  collapseDiff,
  formatRate,
  hasChanges,
  lineDiff,
  renderSkillBlock,
  type DiffLine,
} from "./skills";

/** Compact form for assertions: "  same", "- removed", "+ added". */
const show = (lines: DiffLine[]) =>
  lines.map((l) => (l.kind === "same" ? "  " : l.kind === "del" ? "- " : "+ ") + l.text);

describe("renderSkillBlock", () => {
  it("matches the server renderSkill on the shared example (AC-S14)", () => {
    expect(
      renderSkillBlock({
        name: "edge-cases",
        description: "Flag happy-path-only tests.",
        body: "# Rule\nCheck 0, 1 and max.",
      }),
    ).toBe("### edge-cases\nFlag happy-path-only tests.\n\n# Rule\nCheck 0, 1 and max.");
  });

  it("omits a blank description", () => {
    expect(renderSkillBlock({ name: "x", description: "  ", body: "b" })).toBe("### x\n\nb");
  });
});

describe("formatRate / acceptColor", () => {
  it("formats rates as whole percent and null as a dash, never 0%", () => {
    expect(formatRate(0.714)).toBe("71%");
    expect(formatRate(0)).toBe("0%");
    expect(formatRate(null)).toBe("—");
    expect(formatRate(undefined)).toBe("—");
  });

  it("colours accept rate by threshold: ≥70 ok, 50–69 warn, <50 crit, null none", () => {
    expect(acceptColor(0.7)).toBe("var(--ok)");
    expect(acceptColor(0.695)).toBe("var(--ok)"); // rounds to 70%, as displayed
    expect(acceptColor(0.69)).toBe("var(--warn)");
    expect(acceptColor(0.5)).toBe("var(--warn)");
    expect(acceptColor(0.49)).toBe("var(--crit)");
    expect(acceptColor(null)).toBeUndefined();
  });
});

describe("approxTokens", () => {
  it("is ceil(chars / 4)", () => {
    expect(approxTokens("")).toBe(0);
    expect(approxTokens("abcde")).toBe(2);
  });
});

describe("lineDiff", () => {
  it("reports added, removed and unchanged lines in order", () => {
    const a = "# Rule\nold line\nkeep\ngone";
    const b = "# Rule\nnew line\nkeep\nextra";
    expect(show(lineDiff(a, b))).toEqual([
      "  # Rule",
      "- old line",
      "+ new line",
      "  keep",
      "- gone",
      "+ extra",
    ]);
  });

  it("handles identical, empty and one-sided inputs", () => {
    expect(hasChanges(lineDiff("a\nb", "a\nb"))).toBe(false);
    expect(lineDiff("", "")).toEqual([]);
    expect(show(lineDiff("", "x\ny"))).toEqual(["+ x", "+ y"]);
    expect(show(lineDiff("x", ""))).toEqual(["- x"]);
  });

  it("finds the longest common subsequence, not just a positional match", () => {
    // Inserting a line at the top must not mark every following line as changed.
    expect(show(lineDiff("a\nb\nc", "new\na\nb\nc"))).toEqual(["+ new", "  a", "  b", "  c"]);
  });

  it("keeps markup as plain text (diff is rendered as text, never HTML)", () => {
    const lines = lineDiff("", "<script>alert(1)</script>");
    expect(lines).toEqual([{ kind: "add", text: "<script>alert(1)</script>" }]);
  });
});

describe("collapseDiff", () => {
  it("keeps ±3 lines of context and folds the rest into gaps", () => {
    const a = Array.from({ length: 20 }, (_, i) => `l${i}`).join("\n");
    const b = a.replace("l10", "L10");
    const rows = collapseDiff(lineDiff(a, b), 3);
    expect(rows[0]).toEqual({ kind: "gap", count: 7 }); // l0..l6
    expect(rows.filter((r) => r.kind === "same")).toHaveLength(6); // l7..l9, l11..l13
    expect(rows[rows.length - 1]).toEqual({ kind: "gap", count: 6 }); // l14..l19
  });

  it("returns a single gap when nothing changed", () => {
    expect(collapseDiff(lineDiff("a\nb", "a\nb"))).toEqual([{ kind: "gap", count: 2 }]);
  });
});
