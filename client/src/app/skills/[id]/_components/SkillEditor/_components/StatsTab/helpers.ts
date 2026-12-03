import type { SkillStats } from "@devdigest/shared";
import { CATEGORY_COLOR, CATEGORY_ORDER } from "./constants";

export interface CategorySlice {
  label: string;
  value: number;
  color: string;
}

/** Donut slices: finding COUNTS per category, zero categories dropped (S3). */
export function categorySlices(byCategory: SkillStats["findings_by_category"]): CategorySlice[] {
  return CATEGORY_ORDER.map((c) => ({ label: c, value: byCategory[c] ?? 0, color: CATEGORY_COLOR[c] })).filter(
    (sl) => sl.value > 0,
  );
}
