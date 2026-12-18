"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import { ApiError } from "@/lib/api";
import { githubPrUrl } from "@/lib/github-urls";
import { usePrHistory } from "@/lib/hooks/pr-history";
import { s } from "./styles";

interface PriorPrsProps {
  prId: string | null;
  repoFullName: string | null;
}

/** Collapsible "prior PRs" block; independent of the index state, failures stay inline and quiet. */
export function PriorPrs({ prId, repoFullName }: PriorPrsProps) {
  const t = useTranslations("blast");
  const [open, setOpen] = React.useState(false);
  const { data, isError, error } = usePrHistory(prId);

  if (isError) {
    const code = error instanceof ApiError ? error.code : undefined;
    return <p style={s.noticeStatus}>{code === "config_error" ? t("history.configError") : t("history.unavailable")}</p>;
  }
  if (!data) return null;

  const items = data.history;
  return (
    <div style={s.history}>
      <button type="button" aria-expanded={open} style={s.historyToggle} onClick={() => setOpen((o) => !o)}>
        <Icon.History size={14} aria-hidden style={s.callerIcon} />
        <span style={s.historyLabel}>{t("history.title")}</span>
        <span style={s.pill}>{items.length}</span>
        <Icon.ChevronRight size={14} aria-hidden style={s.chevron(open)} />
      </button>
      {open &&
        (items.length === 0 ? (
          <p style={s.noticeStatus}>{t("history.empty")}</p>
        ) : (
          <>
            <p style={s.noticeStatus}>{t("history.hint")}</p>
            <ul style={s.historyList}>
              {items.map((p) => (
                <li key={p.pr_number} style={s.historyRow}>
                  {repoFullName ? (
                    <a href={githubPrUrl(repoFullName, p.pr_number)} target="_blank" rel="noreferrer noopener" className="mono">
                      #{p.pr_number}
                    </a>
                  ) : (
                    <span className="mono">#{p.pr_number}</span>
                  )}
                  <span style={s.historyTitle}>{p.title}</span>
                  <span style={s.muted}>
                    {p.author} · {p.merged_at.slice(0, 10)}
                  </span>
                  <span style={s.muted} title={p.files_overlap.join("\n")}>
                    {t("history.files", { count: p.files_overlap.length })}
                  </span>
                </li>
              ))}
            </ul>
          </>
        ))}
    </div>
  );
}
