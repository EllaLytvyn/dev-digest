import type { CSSProperties } from "react";

export const s = {
  header: {
    display: "flex",
    alignItems: "center",
    gap: 12,
    padding: "16px 28px 0",
    flexShrink: 0,
    minWidth: 0,
  } satisfies CSSProperties,
  name: {
    fontSize: 18,
    fontWeight: 700,
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
  } satisfies CSSProperties,
  right: { marginLeft: "auto" } satisfies CSSProperties,
  tabsBar: { flexShrink: 0, marginTop: 8 } satisfies CSSProperties,
  body: { flex: 1, minHeight: 0, overflow: "auto", padding: "24px 28px 40px" } satisfies CSSProperties,
} as const;
