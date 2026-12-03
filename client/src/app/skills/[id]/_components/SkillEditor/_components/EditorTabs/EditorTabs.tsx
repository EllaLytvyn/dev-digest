/* EditorTabs — the skill editor's tab bar. Same look as the UI-kit `Tabs`, plus
   disabled tabs with a tooltip (Evals until L06), which `Tabs` cannot do. */
"use client";

import React from "react";
import { Icon, type IconName } from "@devdigest/ui";
import { s } from "./styles";

export interface EditorTabDef {
  key: string;
  label: string;
  icon: IconName;
  disabled?: boolean;
  /** Tooltip, shown on the wrapper so it also works on a disabled button. */
  title?: string;
}

export function EditorTabs({
  tabs,
  value,
  onChange,
}: {
  tabs: EditorTabDef[];
  value: string;
  onChange: (key: string) => void;
}) {
  return (
    <div role="tablist" style={s.bar}>
      {tabs.map((tb) => {
        const on = tb.key === value;
        const I = Icon[tb.icon];
        return (
          <span key={tb.key} title={tb.title}>
            <button
              role="tab"
              aria-selected={on}
              disabled={tb.disabled}
              onClick={() => !on && onChange(tb.key)}
              style={s.tab(on, !!tb.disabled)}
            >
              <I size={14} style={s.icon(on)} />
              {tb.label}
            </button>
          </span>
        );
      })}
    </div>
  );
}
