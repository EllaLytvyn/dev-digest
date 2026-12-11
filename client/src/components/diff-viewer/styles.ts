import type { CSSProperties } from "react";
import { SEV, type Severity } from "@devdigest/ui";
import type { Line } from "./helpers";

/** Co-located styles for the DiffViewer (extracted from inline styles). */
export const s = {
  list: { display: "flex", flexDirection: "column", gap: 10 } satisfies CSSProperties,
  empty: { padding: "24px", fontSize: 14, color: "var(--text-muted)", textAlign: "center" } satisfies CSSProperties,
  fileCard: {
    border: "1px solid var(--border)",
    borderRadius: 7,
    overflow: "hidden",
    background: "var(--bg-elevated)",
  } satisfies CSSProperties,
  fileHeader: {
    display: "flex",
    alignItems: "center",
    gap: 10,
    padding: "10px 12px",
    cursor: "pointer",
  } satisfies CSSProperties,
  fileIcon: { color: "var(--text-muted)" } satisfies CSSProperties,
  filePath: {
    fontSize: 13,
    fontWeight: 500,
    flex: 1,
    minWidth: 0,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  } satisfies CSSProperties,
  findingDot: (sev: Severity): CSSProperties => ({
    width: 8,
    height: 8,
    borderRadius: "50%",
    background: SEV[sev].c,
    flexShrink: 0,
  }),
  fileFindings: {
    display: "inline-flex",
    flexShrink: 0,
    gap: 10,
    fontSize: 12,
    textDecoration: "underline dotted",
    textUnderlineOffset: 3,
  } satisfies CSSProperties,
  fileStat: { fontSize: 12 } satisfies CSSProperties,
  addText: { color: "var(--code-add-text)" } satisfies CSSProperties,
  delText: { color: "var(--code-del-text)" } satisfies CSSProperties,
  fileBody: {
    borderTop: "1px solid var(--border)",
    padding: "8px 0",
    background: "var(--bg-surface)",
  } satisfies CSSProperties,
  noDiff: {
    padding: "14px 18px",
    fontSize: 13,
    color: "var(--text-muted)",
    textAlign: "center",
  } satisfies CSSProperties,
  hunk: {
    fontSize: 12,
    lineHeight: "20px",
    color: "var(--accent-text)",
    background: "var(--accent-bg)",
    padding: "0 14px",
  } satisfies CSSProperties,
  lineNo: {
    width: 44,
    textAlign: "right",
    padding: "0 10px 0 0",
    color: "var(--text-muted)",
    userSelect: "none",
    flexShrink: 0,
  } satisfies CSSProperties,
  lineText: {
    flex: 1,
    whiteSpace: "pre-wrap",
    wordBreak: "break-word",
    color: "var(--text-primary)",
    paddingRight: 12,
  } satisfies CSSProperties,
  findingToggles: {
    display: "flex",
    flexDirection: "column",
    gap: 2,
    flexShrink: 0,
  } satisfies CSSProperties,
} as const;

/** Chevron rotates 90deg when the file card is open. */
export function chevronFor(open: boolean): CSSProperties {
  return {
    color: "var(--text-muted)",
    transform: open ? "rotate(90deg)" : "none",
    transition: "transform .12s",
  };
}

/** Row background per line kind (add/del tinted, others transparent). */
export function lineRowFor(kind: Line["kind"]): CSSProperties {
  const background = kind === "add" ? "var(--code-add)" : kind === "del" ? "var(--code-del)" : "transparent";
  return { display: "flex", alignItems: "stretch", fontSize: 13, lineHeight: "20px", background };
}

/** Gutter sign colour per line kind. */
export function lineSignFor(kind: Line["kind"]): CSSProperties {
  return {
    width: 14,
    textAlign: "center",
    color: kind === "add" ? "var(--code-add-text)" : kind === "del" ? "var(--code-del-text)" : "var(--text-muted)",
    flexShrink: 0,
  };
}

/** Left stripe (3px, longhand borders — never mix shorthand + longhand on rerender) in the severity colour. */
export function findingStripeFor(severity: string): CSSProperties {
  const c = (SEV[severity as Severity] ?? SEV.INFO).c;
  return { borderLeftWidth: 3, borderLeftStyle: "solid", borderLeftColor: c };
}

/** A line that carries findings: a clickable strip — stripe, tint of the same severity, thin frame. */
export function findingLineFor(severity: Severity): CSSProperties {
  return {
    ...findingStripeFor(severity),
    borderTopWidth: 1,
    borderTopStyle: "solid",
    borderTopColor: "var(--accent-text)",
    borderBottomWidth: 1,
    borderBottomStyle: "solid",
    borderBottomColor: "var(--accent-text)",
    background: SEV[severity].bg,
    cursor: "pointer",
  };
}

/** One icon button per finding at the end of its line: filled = its card is open. */
export function findingToggleFor(severity: Severity, open: boolean): CSSProperties {
  const c = SEV[severity].c;
  return {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    width: 22,
    height: 20,
    padding: 0,
    border: `1px solid ${c}`,
    borderRadius: 4,
    background: open ? c : "transparent",
    color: open ? "var(--bg-primary)" : c,
    cursor: "pointer",
  };
}

/** Right-hand severity label on a line that carries findings. */
export function findingLabelFor(severity: string): CSSProperties {
  const sev = SEV[severity as Severity] ?? SEV.INFO;
  return {
    alignSelf: "center",
    flexShrink: 0,
    margin: "0 10px 0 6px",
    padding: "0 6px",
    borderRadius: 4,
    fontSize: 11,
    fontWeight: 600,
    lineHeight: "16px",
    color: sev.c,
    background: sev.bg,
  };
}

/** Card frame of a finding comment: indented like `cs.thread`, severity-coloured left edge. */
export function findingBorderFor(severity: string): CSSProperties {
  return {
    margin: "6px 14px 8px 58px",
    borderTopWidth: 1,
    borderTopStyle: "solid",
    borderTopColor: "var(--border)",
    borderRightWidth: 1,
    borderRightStyle: "solid",
    borderRightColor: "var(--border)",
    borderBottomWidth: 1,
    borderBottomStyle: "solid",
    borderBottomColor: "var(--border)",
    borderRadius: 6,
    background: "var(--bg-elevated)",
    overflow: "hidden",
    ...findingStripeFor(severity),
  };
}

/** Layout of the pieces inside a FindingComment. */
export const findingCommentStyles = {
  header: {
    display: "flex",
    alignItems: "flex-start",
    gap: 12,
    width: "100%",
    padding: "12px 14px",
    background: "transparent",
    border: "none",
    cursor: "pointer",
    textAlign: "left",
    color: "var(--text-primary)",
  } satisfies CSSProperties,
  headerMain: { flex: 1, minWidth: 0 } satisfies CSSProperties,
  titleRow: { display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" } satisfies CSSProperties,
  location: { fontSize: 13, color: "var(--text-secondary)" } satisfies CSSProperties,
  metaRow: { display: "flex", alignItems: "center", gap: 12, marginTop: 4, flexWrap: "wrap" } satisfies CSSProperties,
  title: (dismissed: boolean): CSSProperties => ({
    fontSize: 14,
    fontWeight: 600,
    textDecoration: dismissed ? "line-through" : "none",
  }),
  tag: { fontSize: 11, color: "var(--text-muted)" } satisfies CSSProperties,
  chevron: (open: boolean): CSSProperties => ({
    color: "var(--text-muted)",
    transform: open ? "rotate(180deg)" : "none",
    transition: "transform .12s",
    flexShrink: 0,
  }),
  body: {
    padding: "12px 14px 14px",
    borderTop: "1px solid var(--border)",
    display: "flex",
    flexDirection: "column",
    gap: 12,
  } satisfies CSSProperties,
  prose: { fontSize: 13, lineHeight: "19px", color: "var(--text-secondary)", wordBreak: "break-word" } satisfies CSSProperties,
  suggestionLabel: {
    fontSize: 11,
    fontWeight: 700,
    textTransform: "uppercase",
    letterSpacing: "0.06em",
    color: "var(--text-muted)",
    marginBottom: 4,
  } satisfies CSSProperties,
  actions: { display: "flex", gap: 8 } satisfies CSSProperties,
} as const;
