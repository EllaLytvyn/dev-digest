"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Icon, MonoLink } from "@devdigest/ui";
import type { PrBlastImpact } from "@devdigest/shared";
import { callerName, callerUrl, symbolLabel } from "./helpers";
import { s } from "./styles";

interface BlastSymbolRowProps {
  impact: PrBlastImpact;
  files: string;
  kind: string | undefined;
  repoFullName: string | null;
  indexedSha: string | null;
}

export function BlastSymbolRow({ impact, files, kind, repoFullName, indexedSha }: BlastSymbolRowProps) {
  const t = useTranslations("blast");
  const [open, setOpen] = React.useState(true);
  const capped = impact.callers.length < impact.callers_total;

  return (
    <li style={s.item}>
      <button type="button" aria-expanded={open} style={s.row} onClick={() => setOpen((o) => !o)}>
        <Icon.ChevronRight size={14} aria-hidden style={s.chevron(open)} />
        <Icon.Code size={14} aria-hidden style={s.symbolIcon} />
        <span className="mono" style={s.name}>
          {symbolLabel(impact.symbol, kind)}
        </span>
        <span style={s.count}>{t("callerCount", { count: impact.callers_total })}</span>
      </button>
      {open && (
        <div style={s.details}>
          {files && <div>{t("definedIn", { files })}</div>}
          {impact.callers.map((c) => {
            const href = callerUrl(repoFullName, indexedSha, c.file, c.line);
            const label = `${c.file}:${c.line}`;
            const name = callerName(c.name, c.file);
            return (
              <div key={`${c.file}:${c.line}:${c.name}`} style={s.caller}>
                <Icon.CornerDownRight size={13} aria-hidden style={s.callerIcon} />
                {href ? <MonoLink href={href}>{label}</MonoLink> : <span className="mono">{label}</span>}
                {name && (
                  <span className="mono" style={s.callerName}>
                    {name}
                  </span>
                )}
              </div>
            );
          })}
          {capped && (
            <div style={s.muted}>{t("showing", { shown: impact.callers.length, total: impact.callers_total })}</div>
          )}
          {(impact.endpoints_affected.length > 0 || impact.crons_affected.length > 0) && (
            <div style={s.chips}>
              {impact.endpoints_affected.map((e) => (
                <Badge key={`e:${e}`} mono icon="Globe" color="var(--accent-text)" bg="var(--accent-bg)" style={s.chip}>
                  {e}
                </Badge>
              ))}
              {impact.endpoints_affected.length > 0 && impact.crons_affected.length > 0 && <div style={s.chipBreak} />}
              {impact.crons_affected.map((c) => (
                <Badge key={`c:${c}`} mono icon="Clock" color="var(--warn)" bg="var(--warn-bg)" style={s.chip}>
                  {c}
                </Badge>
              ))}
            </div>
          )}
        </div>
      )}
    </li>
  );
}
