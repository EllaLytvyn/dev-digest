import React from "react";
import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import type { BlastTotals } from "./helpers";
import { s } from "./styles";

export function BlastStats({ totals }: { totals: BlastTotals }) {
  const t = useTranslations("blast");
  const items = [
    { Glyph: Icon.Code, key: "symbols", n: totals.symbols },
    { Glyph: Icon.CornerDownRight, key: "callers", n: totals.callers },
    { Glyph: Icon.Globe, key: "endpoints", n: totals.endpoints },
    { Glyph: Icon.Clock, key: "crons", n: totals.crons },
  ] as const;

  return (
    <div style={s.stats}>
      {items.map(({ Glyph, key, n }) => (
        <span key={key} style={s.stat}>
          <Glyph size={14} aria-hidden />
          <span>{t.rich(`stat.${key}`, { count: n, b: (c) => <b style={s.statNumber}>{c}</b> })}</span>
        </span>
      ))}
    </div>
  );
}
