"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { ErrorState, Icon, SectionLabel, Skeleton } from "@devdigest/ui";
import type { BlastRadius, DownstreamImpact } from "@devdigest/shared";
import { useBlast } from "@/lib/hooks/blast";
import { s } from "./styles";

export function BlastCard({ prId }: { prId: string | null }) {
  const t = useTranslations("blast");
  const { data, isLoading, isError, refetch } = useBlast(prId);

  return (
    <section style={s.column}>
      <SectionLabel icon="GitBranch">{t("title")}</SectionLabel>
      {isLoading ? (
        <div role="status" aria-label={t("loading")}>
          <Skeleton height={72} />
        </div>
      ) : isError || !data ? (
        <ErrorState title={t("errorTitle")} onRetry={() => refetch()} />
      ) : (
        <div style={s.card}>
          {/* Nothing to list: the server's summary says why (not indexed / no symbols). */}
          {data.downstream.length === 0 ? <p style={s.emptyBody}>{data.summary}</p> : <BlastList blast={data} />}
        </div>
      )}
    </section>
  );
}

function BlastList({ blast }: { blast: BlastRadius }) {
  const t = useTranslations("blast");
  const { downstream, changed_symbols } = blast;
  const callers = downstream.reduce((n, d) => n + d.callers.length, 0);
  const endpoints = new Set(downstream.flatMap((d) => d.endpoints_affected)).size;

  return (
    <>
      <div style={s.blastStats}>
        <span>{t("stat.symbols", { count: downstream.length })}</span>
        <span>{t("stat.callers", { count: callers })}</span>
        <span style={s.blastEndpoints}>{t("stat.endpoints", { count: endpoints })}</span>
      </div>
      <ul style={s.blastList}>
        {downstream.map((d) => (
          <BlastRow
            key={d.symbol}
            impact={d}
            files={changed_symbols.filter((c) => c.name === d.symbol).map((c) => c.file)}
          />
        ))}
      </ul>
    </>
  );
}

function BlastRow({ impact, files }: { impact: DownstreamImpact; files: string[] }) {
  const t = useTranslations("blast");
  const [open, setOpen] = React.useState(false);

  return (
    <li style={s.blastItem}>
      <button type="button" aria-expanded={open} style={s.blastRow} onClick={() => setOpen((o) => !o)}>
        <span aria-hidden style={s.blastTriangle(open)}>
          ▸
        </span>
        <Icon.Code size={13} style={s.blastIcon} />
        <span className="mono" style={s.blastName}>
          {impact.symbol}
        </span>
        <span style={s.blastCount}>{t("callerCount", { count: impact.callers.length })}</span>
      </button>
      {open && (
        <div style={s.blastDetails}>
          <div>{t("definedIn", { files: files.join(", ") })}</div>
          {impact.callers.length === 0 ? (
            <div>{t("noCallers")}</div>
          ) : (
            impact.callers.map((c) => (
              <div key={`${c.file}:${c.line}:${c.name}`} className="mono">
                {c.file}:{c.line} · {c.name}
              </div>
            ))
          )}
        </div>
      )}
    </li>
  );
}
