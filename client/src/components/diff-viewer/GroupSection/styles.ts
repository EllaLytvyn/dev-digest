import type { CSSProperties } from "react";
import { SEV, type Severity } from "@devdigest/ui";

const TOGGLE = {
  flex: 1,
  minWidth: 0,
  display: "flex",
  alignItems: "center",
  gap: 8,
  padding: "12px 0",
  background: "transparent",
  border: "none",
  color: "var(--text-primary)",
  fontSize: 14,
  cursor: "pointer",
  textAlign: "left",
} satisfies CSSProperties;

export const gs = {
  section: { display: "flex", flexDirection: "column", gap: 10 } satisfies CSSProperties,
  header: {
    position: "sticky",
    /** Set by PrDetailHeader, which is sticky too and would cover this header. */
    top: "var(--pr-header-h, 0px)",
    zIndex: 1,
    display: "flex",
    alignItems: "center",
    gap: 10,
    padding: "0 4px",
    background: "var(--bg-primary)",
  } satisfies CSSProperties,
  toggle: TOGGLE,
  /** A group without files: nothing to expand, so it is not clickable. */
  toggleEmpty: { ...TOGGLE, cursor: "default" } satisfies CSSProperties,
  allButton: {
    display: "inline-flex",
    flexShrink: 0,
    padding: 5,
    background: "transparent",
    border: "1px solid var(--border)",
    borderRadius: 6,
    color: "var(--text-muted)",
    cursor: "pointer",
  } satisfies CSSProperties,
  chevronEmpty: { opacity: 0.4 } satisfies CSSProperties,
  swatch: (color: string): CSSProperties => ({
    width: 10,
    height: 10,
    borderRadius: 2,
    background: color,
    flexShrink: 0,
  }),
  label: { fontWeight: 600, whiteSpace: "nowrap" } satisfies CSSProperties,
  /** Takes the free space, so the badge and the file count sit at the right edge. */
  hint: {
    flex: 1,
    minWidth: 0,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    fontSize: 13,
    color: "var(--text-muted)",
  } satisfies CSSProperties,
  findingBadge: (sev: Severity): CSSProperties => ({
    display: "inline-flex",
    alignItems: "center",
    gap: 4,
    fontSize: 12,
    fontWeight: 600,
    color: SEV[sev].c,
  }),
  count: { fontSize: 12, whiteSpace: "nowrap", color: "var(--text-muted)" } satisfies CSSProperties,
  files: { display: "flex", flexDirection: "column", gap: 10 } satisfies CSSProperties,
};
