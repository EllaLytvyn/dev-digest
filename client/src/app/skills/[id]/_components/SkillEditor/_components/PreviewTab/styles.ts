import type { CSSProperties } from "react";

export const s = {
  wrap: { maxWidth: 860 } satisfies CSSProperties,
  h3: { fontSize: 16, fontWeight: 700 } satisfies CSSProperties,
  subtitle: { fontSize: 13, color: "var(--text-secondary)", margin: "4px 0 16px" } satisfies CSSProperties,
  note: {
    display: "flex",
    gap: 8,
    alignItems: "center",
    padding: "10px 12px",
    borderRadius: 7,
    background: "var(--bg-hover)",
    color: "var(--text-secondary)",
    fontSize: 13,
    marginBottom: 16,
  } satisfies CSSProperties,
  block: {
    padding: "22px 24px",
    borderRadius: 8,
    border: "1px solid var(--border)",
    background: "var(--bg-elevated)",
    fontSize: 14,
  } satisfies CSSProperties,
  footnote: { fontSize: 12, color: "var(--text-muted)", marginTop: 10 } satisfies CSSProperties,
} as const;
