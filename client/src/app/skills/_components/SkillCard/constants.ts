import type { SkillType } from "@devdigest/shared";

/** Tinted background of the type badge; its text colour is SKILL_TYPE_COLOR. */
export const SKILL_TYPE_BG = {
  rubric: "var(--accent-bg)",
  convention: "var(--ok-bg)",
  security: "var(--crit-bg)",
  custom: "var(--bg-hover)",
} as const satisfies Record<SkillType, string>;
