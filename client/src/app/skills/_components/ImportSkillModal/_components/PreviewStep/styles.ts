import type { CSSProperties } from "react";

export const p = {
  core: { fontSize: 13, color: "var(--text-secondary)", marginBottom: 12 } satisfies CSSProperties,
  warning: {
    display: "flex",
    gap: 8,
    alignItems: "flex-start",
    padding: "8px 12px",
    borderRadius: 7,
    background: "var(--warn-bg)",
    fontSize: 13,
    marginBottom: 12,
  } satisfies CSSProperties,
  warnIcon: { color: "var(--warn)", flexShrink: 0, marginTop: 2 } satisfies CSSProperties,
  grid: { display: "grid", gridTemplateColumns: "1fr 180px", gap: 14 } satisfies CSSProperties,
  bodyBox: {
    maxHeight: 260,
    overflow: "auto",
    padding: "12px 14px",
    borderRadius: 7,
    border: "1px solid var(--border)",
    background: "var(--bg-surface)",
    fontSize: 13.5,
  } satisfies CSSProperties,
  ignored: { fontSize: 12.5, color: "var(--text-muted)", lineHeight: 1.5 } satisfies CSSProperties,
} as const;
