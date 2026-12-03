import type { CSSProperties } from "react";

const border = (color: string): CSSProperties => ({
  // Longhands: the drop indicator changes one side on rerender (client INSIGHTS,
  // "Updating a style property during rerender").
  borderTopWidth: 1,
  borderRightWidth: 1,
  borderBottomWidth: 1,
  borderLeftWidth: 1,
  borderStyle: "solid",
  borderTopColor: color,
  borderRightColor: "var(--border)",
  borderBottomColor: "var(--border)",
  borderLeftColor: "var(--border)",
});

/** Co-located styles for one Skills-tab row. */
export const s = {
  row: (dropTarget: boolean, dragging: boolean): CSSProperties => ({
    display: "flex",
    alignItems: "center",
    gap: 12,
    padding: "10px 14px",
    borderRadius: 8,
    background: "var(--bg-surface)",
    opacity: dragging ? 0.5 : 1,
    outlineOffset: 2,
    ...border(dropTarget ? "var(--accent)" : "var(--border)"),
  }),
  handle: (active: boolean): CSSProperties => ({
    display: "inline-flex",
    color: active ? "var(--text-muted)" : "transparent",
    cursor: active ? "grab" : "default",
    flexShrink: 0,
  }),
  srOnly: {
    position: "absolute",
    width: 1,
    height: 1,
    overflow: "hidden",
    clip: "rect(0 0 0 0)",
    whiteSpace: "nowrap",
  } satisfies CSSProperties,
  name: (linked: boolean): CSSProperties => ({
    fontSize: 13.5,
    fontWeight: 500,
    color: linked ? "var(--text-primary)" : "var(--text-secondary)",
    textDecoration: "none",
    minWidth: 0,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  }),
  disabledLink: { textDecoration: "none", display: "inline-flex" } satisfies CSSProperties,
  badges: { marginLeft: "auto", display: "flex", alignItems: "center", gap: 8, flexShrink: 0 } satisfies CSSProperties,
} as const;
