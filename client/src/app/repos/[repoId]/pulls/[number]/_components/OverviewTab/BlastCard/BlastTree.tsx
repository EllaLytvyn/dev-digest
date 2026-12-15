"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { PrBlast } from "@devdigest/shared";
import { BlastSymbolRow } from "./BlastSymbolRow";
import { definedIn, splitSymbols, symbolLabel } from "./helpers";
import { s } from "./styles";

interface BlastTreeProps {
  blast: PrBlast;
  repoFullName: string | null;
}

export function BlastTree({ blast, repoFullName }: BlastTreeProps) {
  const t = useTranslations("blast");
  const [foldedOpen, setFoldedOpen] = React.useState(false);
  const { withCallers, withoutCallers } = splitSymbols(blast.downstream);

  return (
    <ul style={s.list}>
      {withCallers.map((d) => {
        const def = definedIn(blast, d.symbol);
        return (
          <BlastSymbolRow
            key={d.symbol}
            impact={d}
            files={def.files}
            kind={def.kind}
            repoFullName={repoFullName}
            indexedSha={blast.indexed_sha}
          />
        );
      })}
      {withoutCallers.length > 0 && (
        <li style={s.folded}>
          <button type="button" aria-expanded={foldedOpen} style={s.row} onClick={() => setFoldedOpen((o) => !o)}>
            <span style={s.count}>{t("withoutCallers", { count: withoutCallers.length })}</span>
          </button>
          {foldedOpen && (
            <ul style={s.details}>
              {withoutCallers.map((d) => {
                const def = definedIn(blast, d.symbol);
                return (
                  <li key={d.symbol} style={s.foldedItem}>
                    <span className="mono">{symbolLabel(d.symbol, def.kind)}</span>
                    {def.files && <span style={s.muted}> · {def.files}</span>}
                  </li>
                );
              })}
            </ul>
          )}
        </li>
      )}
    </ul>
  );
}
