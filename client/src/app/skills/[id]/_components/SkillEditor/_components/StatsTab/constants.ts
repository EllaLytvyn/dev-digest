import type { FindingCategory } from "@devdigest/shared";

/** Finding category → chart colour (UI kit tokens; there is no separate chart palette). */
export const CATEGORY_COLOR = {
  security: "var(--crit)",
  bug: "var(--warn)",
  perf: "var(--accent)",
  style: "var(--text-muted)",
  test: "var(--ok)",
} as const satisfies Record<FindingCategory, string>;

/** Legend / slice order. */
export const CATEGORY_ORDER = Object.keys(CATEGORY_COLOR) as FindingCategory[];
