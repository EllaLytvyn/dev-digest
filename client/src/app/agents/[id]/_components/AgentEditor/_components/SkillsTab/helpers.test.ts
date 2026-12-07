import { describe, it, expect } from "vitest";
import type { Skill } from "@devdigest/shared";
import {
  countEnabledLinked,
  linkedIdsInOrder,
  matchesFilter,
  moveLinked,
  orderForAgentTab,
  toggleLinked,
} from "./helpers";

const skill = (id: string, name: string, enabled = true): Skill => ({
  id,
  name,
  description: "d",
  type: "rubric",
  source: "manual",
  body: "b",
  enabled,
  version: 1,
});

describe("SkillsTab helpers", () => {
  it("orderForAgentTab: linked first in link order, then unlinked by name; drops unknown ids", () => {
    const skills = [skill("c", "charlie"), skill("a", "alpha"), skill("b", "bravo"), skill("d", "delta")];
    const linked = linkedIdsInOrder([
      { agent_id: "ag", skill_id: "d", order: 1 },
      { agent_id: "ag", skill_id: "gone", order: 2 },
      { agent_id: "ag", skill_id: "b", order: 0 },
    ]);
    expect(linked).toEqual(["b", "d", "gone"]);
    const rows = orderForAgentTab(skills, linked);
    expect(rows.map((r) => [r.skill.id, r.linked])).toEqual([
      ["b", true],
      ["d", true],
      ["a", false],
      ["c", false],
    ]);
  });

  it("toggleLinked appends on check and removes on uncheck", () => {
    expect(toggleLinked(["a", "b"], "c", true)).toEqual(["a", "b", "c"]);
    expect(toggleLinked(["a", "b", "c"], "b", false)).toEqual(["a", "c"]);
    expect(toggleLinked(["a", "b"], "a", true)).toEqual(["b", "a"]);
  });

  it("moveLinked puts the id at the target index, clamped; unknown id is a no-op", () => {
    expect(moveLinked(["a", "b", "c"], "a", 2)).toEqual(["b", "c", "a"]);
    expect(moveLinked(["a", "b", "c"], "c", 0)).toEqual(["c", "a", "b"]);
    expect(moveLinked(["a", "b", "c"], "b", 9)).toEqual(["a", "c", "b"]);
    expect(moveLinked(["a", "b"], "x", 0)).toEqual(["a", "b"]);
  });

  it("countEnabledLinked counts linked AND globally enabled; matchesFilter is case-insensitive", () => {
    const rows = orderForAgentTab([skill("a", "Alpha"), skill("b", "beta", false), skill("c", "gamma")], ["a", "b"]);
    expect(countEnabledLinked(rows)).toBe(1);
    expect(matchesFilter({ name: "PR-Quality" }, " quality ")).toBe(true);
    expect(matchesFilter({ name: "x" }, "  ")).toBe(true);
    expect(matchesFilter({ name: "x" }, "y")).toBe(false);
  });
});
