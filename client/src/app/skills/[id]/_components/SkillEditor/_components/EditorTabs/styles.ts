import type { CSSProperties } from "react";

/** Mirrors vendor/ui kit/Tabs.tsx so the bar looks like every other tab bar. */
export const s = {
  bar: { display: "flex", gap: 2, padding: "0 24px", borderBottom: "1px solid var(--border)" } satisfies CSSProperties,
  tab: (on: boolean, disabled: boolean): CSSProperties => ({
    display: "flex",
    alignItems: "center",
    gap: 8,
    padding: "12px 16px",
    border: "none",
    background: "transparent",
    borderBottom: "2px solid " + (on ? "var(--accent)" : "transparent"),
    marginBottom: -1,
    cursor: disabled ? "not-allowed" : "pointer",
    opacity: disabled ? 0.5 : 1,
    fontSize: 14,
    fontWeight: on ? 600 : 500,
    color: on ? "var(--text-primary)" : "var(--text-secondary)",
  }),
  icon: (on: boolean): CSSProperties => ({ color: on ? "var(--accent)" : "var(--text-muted)" }),
} as const;
