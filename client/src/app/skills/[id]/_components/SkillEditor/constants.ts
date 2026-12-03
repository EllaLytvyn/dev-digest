import type { IconName } from "@devdigest/ui";

export type SkillTab = "config" | "preview" | "evals" | "stats" | "versions";

/** Editor tabs in display order. Evals is shown but disabled until L06 (D11). */
export const SKILL_TABS: { key: SkillTab; icon: IconName; disabled?: boolean }[] = [
  { key: "config", icon: "Settings" },
  { key: "preview", icon: "Eye" },
  { key: "evals", icon: "FlaskConical", disabled: true },
  { key: "stats", icon: "BarChart" },
  { key: "versions", icon: "History" },
];

/** /skills/new has nothing to preview, measure or version yet. */
export const NEW_SKILL_TABS = SKILL_TABS.filter((tb) => tb.key === "config");
