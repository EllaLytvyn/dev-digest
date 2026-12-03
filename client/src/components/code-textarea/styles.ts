import type { CSSProperties } from "react";

/** Shared metrics: the gutter and the textarea must use the same font + line height
 *  or the numbers drift away from their lines. */
const FONT_SIZE = 13;
const LINE_HEIGHT = 20;
const PAD_Y = 12;
const GUTTER_PAD_LEFT = 12;
const GUTTER_PAD_RIGHT = 10;
/** The textarea's horizontal scrollbar lets it scroll further than the gutter; this makes up for it. */
const SCROLLBAR_ROOM = 24;

export const s = {
  frame: {
    border: "1px solid var(--border-strong)",
    borderRadius: 8,
    background: "var(--bg-elevated)",
    overflow: "hidden",
  } satisfies CSSProperties,
  header: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    padding: "8px 12px",
    borderBottom: "1px solid var(--border)",
    background: "var(--bg-surface)",
    fontSize: 12.5,
    color: "var(--text-secondary)",
  } satisfies CSSProperties,
  body: { display: "flex", alignItems: "stretch" } satisfies CSSProperties,
  /** Holds the gutter's width. The gutter itself is absolute, so a long text never
   *  stretches the row past the textarea (it would stop scrolling in sync). */
  gutterSlot: (digits: number): CSSProperties => ({
    position: "relative",
    flexShrink: 0,
    boxSizing: "border-box",
    width: `calc(${digits}ch + ${GUTTER_PAD_LEFT + GUTTER_PAD_RIGHT + 1}px)`,
    fontSize: FONT_SIZE,
    borderRight: "1px solid var(--border)",
    background: "var(--bg-surface)",
  }),
  gutter: {
    position: "absolute",
    inset: 0,
    overflow: "hidden",
    padding: `${PAD_Y}px ${GUTTER_PAD_RIGHT}px ${PAD_Y + SCROLLBAR_ROOM}px ${GUTTER_PAD_LEFT}px`,
    textAlign: "right",
    userSelect: "none",
    fontSize: FONT_SIZE,
    lineHeight: `${LINE_HEIGHT}px`,
    color: "var(--text-muted)",
    whiteSpace: "pre",
  } satisfies CSSProperties,
  textarea: (rows: number): CSSProperties => ({
    flex: 1,
    minWidth: 0,
    height: rows * LINE_HEIGHT + PAD_Y * 2,
    resize: "vertical",
    padding: `${PAD_Y}px 12px`,
    border: "none",
    outline: "none",
    background: "transparent",
    color: "var(--text-primary)",
    fontSize: FONT_SIZE,
    lineHeight: `${LINE_HEIGHT}px`,
    whiteSpace: "pre",
    overflowWrap: "normal",
    overflow: "auto",
    tabSize: 2,
  }),
} as const;
