import type { CSSProperties } from "react";

export const s = {
  wrap: { maxWidth: 1000, margin: "0 auto", padding: "28px 32px 60px" } satisfies CSSProperties,
  header: { display: "flex", alignItems: "flex-start", gap: 16, marginBottom: 24 } satisfies CSSProperties,
  headerText: { flex: 1, minWidth: 0 } satisfies CSSProperties,
  h1: { fontSize: 24, fontWeight: 700, letterSpacing: "-0.02em", overflowWrap: "anywhere" } satisfies CSSProperties,
  repo: { color: "var(--accent)", fontWeight: 600 } satisfies CSSProperties,
  subtitle: { fontSize: 14, color: "var(--text-secondary)", marginTop: 6 } satisfies CSSProperties,
  toolbar: { display: "flex", alignItems: "center", gap: 12, marginBottom: 18 } satisfies CSSProperties,
  count: { flex: 1, fontSize: 13.5, color: "var(--text-muted)" } satisfies CSSProperties,
  list: { display: "flex", flexDirection: "column", gap: 14 } satisfies CSSProperties,
  error: {
    display: "flex",
    alignItems: "center",
    gap: 12,
    padding: "10px 14px",
    borderRadius: 8,
    background: "var(--crit-bg)",
    color: "var(--crit)",
    fontSize: 13.5,
    marginBottom: 18,
  } satisfies CSSProperties,
  errorText: { flex: 1, minWidth: 0, overflowWrap: "anywhere" } satisfies CSSProperties,
} as const;
