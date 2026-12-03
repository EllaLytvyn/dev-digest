import type { CSSProperties } from "react";
import type { DiffRow } from "@/lib/skills";

const ROW_BG: Record<DiffRow["kind"], string> = {
  add: "var(--ok-bg)",
  del: "var(--crit-bg)",
  same: "transparent",
  gap: "var(--bg-hover)",
};

export const s = {
  body: { padding: "12px 0" } satisfies CSSProperties,
  identical: { padding: "16px 24px", fontSize: 13.5, color: "var(--text-secondary)" } satisfies CSSProperties,
  lines: { fontSize: 12.5, lineHeight: "20px" } satisfies CSSProperties,
  row: (kind: DiffRow["kind"]): CSSProperties => ({
    display: "flex",
    background: ROW_BG[kind],
    color: kind === "gap" ? "var(--text-muted)" : "var(--text-primary)",
  }),
  sign: (kind: DiffRow["kind"]): CSSProperties => ({
    width: 28,
    flexShrink: 0,
    textAlign: "center",
    userSelect: "none",
    color: kind === "add" ? "var(--ok)" : kind === "del" ? "var(--crit)" : "var(--text-muted)",
  }),
  text: { flex: 1, minWidth: 0, whiteSpace: "pre-wrap", overflowWrap: "anywhere", paddingRight: 16 } satisfies CSSProperties,
} as const;
