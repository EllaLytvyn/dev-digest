import type { CSSProperties } from "react";

export const s = {
  descriptionBox: {
    border: "1px solid var(--border)",
    borderRadius: 8,
    background: "var(--bg-elevated)",
    padding: 18,
    fontSize: 14,
    color: "var(--text-secondary)",
    whiteSpace: "pre-wrap",
    lineHeight: 1.55,
  } satisfies CSSProperties,
  /** Two equal cards; one column when there is no room for both. */
  columns: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 380px), 1fr))",
    gap: 24,
  } satisfies CSSProperties,
  column: { display: "flex", flexDirection: "column", minWidth: 0 } satisfies CSSProperties,
  card: {
    flex: 1,
    border: "1px solid var(--border)",
    borderRadius: 8,
    background: "var(--bg-elevated)",
    padding: 18,
    display: "flex",
    flexDirection: "column",
    gap: 14,
  } satisfies CSSProperties,
  emptyTitle: { fontSize: 14, fontWeight: 600, color: "var(--text-secondary)" } satisfies CSSProperties,
  emptyBody: { margin: 0, fontSize: 13, lineHeight: 1.55, color: "var(--text-muted)" } satisfies CSSProperties,
  /** Lines the icon up with the text above (cancels the button's own padding). */
  intentAction: { alignSelf: "flex-start", marginLeft: -9 } satisfies CSSProperties,
  intentSummary: {
    margin: 0,
    paddingLeft: 12,
    borderLeft: "3px solid var(--accent)",
    fontSize: 14,
    lineHeight: 1.55,
    color: "var(--text-secondary)",
  } satisfies CSSProperties,
  intentLists: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
    gap: 16,
  } satisfies CSSProperties,
  scopeLabelIn: {
    fontSize: 11,
    fontWeight: 600,
    letterSpacing: 0.6,
    color: "var(--success, var(--accent))",
    marginBottom: 6,
  } satisfies CSSProperties,
  scopeLabelOut: {
    fontSize: 11,
    fontWeight: 600,
    letterSpacing: 0.6,
    color: "var(--text-muted)",
    marginBottom: 6,
  } satisfies CSSProperties,
  scopeList: { listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 4 } satisfies CSSProperties,
  scopeIcon: { flexShrink: 0, marginTop: 3 } satisfies CSSProperties,
  scopeItem: {
    display: "flex",
    gap: 8,
    alignItems: "flex-start",
    fontSize: 13,
    color: "var(--text-secondary)",
  } satisfies CSSProperties,
} as const;
