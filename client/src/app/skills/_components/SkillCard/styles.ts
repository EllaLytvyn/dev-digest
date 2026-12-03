import type { CSSProperties } from "react";

const oneLine: CSSProperties = { whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" };

/** Co-located styles for SkillCard. */
export const s = {
  card: (active: boolean, enabled: boolean): CSSProperties => ({
    padding: 14,
    borderRadius: 8,
    cursor: "pointer",
    border: "1px solid " + (active ? "var(--border-strong)" : "var(--border)"),
    background: active ? "var(--bg-hover)" : "var(--bg-elevated)",
    opacity: enabled ? 1 : 0.6,
    marginBottom: 10,
  }),
  headerRow: { display: "flex", alignItems: "center", gap: 8 } satisfies CSSProperties,
  name: { ...oneLine, fontSize: 14, fontWeight: 700, flex: 1, minWidth: 0 } satisfies CSSProperties,
  type: { flexShrink: 0 } satisfies CSSProperties,
  toggle: { display: "inline-flex", alignItems: "center", flexShrink: 0 } satisfies CSSProperties,
  srOnly: {
    position: "absolute",
    width: 1,
    height: 1,
    overflow: "hidden",
    clip: "rect(0 0 0 0)",
    whiteSpace: "nowrap",
  } satisfies CSSProperties,
  delete: (busy: boolean): CSSProperties => ({
    background: "none",
    border: "none",
    padding: 4,
    display: "inline-flex",
    flexShrink: 0,
    color: "var(--text-muted)",
    cursor: busy ? "not-allowed" : "pointer",
    opacity: busy ? 0.5 : 1,
  }),
  description: { ...oneLine, fontSize: 13, color: "var(--text-secondary)", margin: "8px 0 6px", lineHeight: 1.4 } satisfies CSSProperties,
  source: { fontSize: 12, color: "var(--text-muted)", marginBottom: 10 } satisfies CSSProperties,
  footer: {
    display: "flex",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 8,
    fontSize: 12,
    color: "var(--text-muted)",
  } satisfies CSSProperties,
  agents: { fontWeight: 500 } satisfies CSSProperties,
} as const;
