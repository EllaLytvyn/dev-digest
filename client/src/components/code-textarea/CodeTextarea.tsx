/* CodeTextarea — a plain monospace <textarea> with a line-number gutter that
   scrolls in sync. No syntax highlighting and no editor dependency: lines never
   wrap (wrap="off"), so each gutter number stays level with its line. */
"use client";

import React from "react";
import { gutterText, lineCount } from "./helpers";
import { s } from "./styles";

export function CodeTextarea({
  value,
  onChange,
  header,
  rows = 16,
  readOnly,
  placeholder,
  "aria-label": ariaLabel,
}: {
  value: string;
  onChange?: (value: string) => void;
  /** Optional bar above the editor (file name, badges, counters). */
  header?: React.ReactNode;
  /** Visible height in lines; the user can still resize vertically. */
  rows?: number;
  readOnly?: boolean;
  placeholder?: string;
  "aria-label"?: string;
}) {
  const gutterRef = React.useRef<HTMLDivElement>(null);

  // The gutter is overflow:hidden; mirror the textarea's vertical scroll into it.
  const syncScroll = (e: React.UIEvent<HTMLTextAreaElement>) => {
    if (gutterRef.current) gutterRef.current.scrollTop = e.currentTarget.scrollTop;
  };

  return (
    <div style={s.frame}>
      {header && <div style={s.header}>{header}</div>}
      <div style={s.body}>
        <div className="mono" style={s.gutterSlot(String(lineCount(value)).length)} aria-hidden="true">
          <div ref={gutterRef} style={s.gutter} data-testid="code-gutter">
            {gutterText(value)}
          </div>
        </div>
        <textarea
          className="mono"
          value={value}
          onChange={(e) => onChange?.(e.target.value)}
          onScroll={syncScroll}
          readOnly={readOnly}
          placeholder={placeholder}
          aria-label={ariaLabel}
          wrap="off"
          spellCheck={false}
          style={s.textarea(rows)}
        />
      </div>
    </div>
  );
}
