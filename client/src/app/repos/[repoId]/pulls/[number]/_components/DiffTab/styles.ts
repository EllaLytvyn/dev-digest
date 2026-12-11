import type { CSSProperties } from "react";

export const s = {
  actions: { display: "flex", alignItems: "center", gap: 8 } satisfies CSSProperties,
  orderToggle: { display: "flex", gap: 8 } satisfies CSSProperties,
  totals: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    paddingBottom: 12,
    borderBottom: "1px solid var(--border)",
    fontSize: 13,
    color: "var(--text-secondary)",
  } satisfies CSSProperties,
  added: { color: "var(--code-add-text)" } satisfies CSSProperties,
  deleted: { color: "var(--code-del-text)" } satisfies CSSProperties,
  muted: { color: "var(--text-muted)" } satisfies CSSProperties,
  tokens: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    margin: "18px 0",
    fontSize: 13,
    color: "var(--text-muted)",
  } satisfies CSSProperties,
  tokensIcon: { color: "var(--warn)", flexShrink: 0 } satisfies CSSProperties,
  largeBanner: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    marginBottom: 14,
    padding: "9px 12px",
    border: "1px solid var(--warn)",
    borderRadius: 6,
    background: "var(--warn-bg)",
    fontSize: 13,
    color: "var(--warn)",
  } satisfies CSSProperties,
} as const;
