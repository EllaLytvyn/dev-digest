import { SKILL_TABS, type SkillTab } from "./constants";

/** `?tab=` → a selectable tab; unknown, missing or disabled (evals) → config. */
export function resolveTab(raw: string | null | undefined): SkillTab {
  const found = SKILL_TABS.find((tb) => tb.key === raw && !tb.disabled);
  return found ? found.key : "config";
}
