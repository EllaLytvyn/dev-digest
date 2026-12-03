/* StatsTab — 30-day usage of a skill (§7, server §6). Tiles: Used by, Pull
   frequency, Accept rate (ring), Findings; the agents linking it; findings by
   category as counts. Every number is a correlation (runs whose prompt held the
   skill), never attribution — the footnote says so (D10). null → "—". */
"use client";

import React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { CircularScore, EmptyState, ErrorState, Icon, Skeleton } from "@devdigest/ui";
import { useSkillStats } from "@/lib/hooks/skills";
import { formatRate, toPercent } from "@/lib/skills";
import { CategoryDonut } from "./_components/CategoryDonut";
import { categorySlices } from "./helpers";
import { s } from "./styles";

function Tile({ label, value, caption, ring }: { label: string; value: string; caption?: string; ring?: number | null }) {
  return (
    <div style={s.tile}>
      <div style={s.tileLabel}>{label}</div>
      <div style={s.tileRow}>
        {ring != null && <CircularScore score={ring} size={40} />}
        <span className="tnum" style={s.tileValue}>
          {value}
        </span>
      </div>
      {caption && <div style={s.tileCaption}>{caption}</div>}
    </div>
  );
}

export function StatsTab({ skillId }: { skillId: string }) {
  const t = useTranslations("skills");
  const { data: stats, isLoading, isError, refetch } = useSkillStats(skillId);

  if (isLoading) return <Skeleton height={220} />;
  if (isError || !stats) return <ErrorState body={t("stats.loadError")} onRetry={() => refetch()} />;

  const days = stats.window_days;
  const slices = categorySlices(stats.findings_by_category);
  const acceptPct = toPercent(stats.accept_rate);

  return (
    <div style={s.wrap}>
      <div style={s.tiles}>
        <Tile label={t("stats.usedBy")} value={t("stats.agentsValue", { count: stats.agents.length })} />
        <Tile
          label={t("stats.pullFrequency")}
          value={formatRate(stats.pull_rate)}
          caption={stats.pull_rate == null ? t("stats.noRuns") : undefined}
        />
        <Tile
          label={t("stats.acceptRate")}
          value={formatRate(stats.accept_rate)}
          ring={acceptPct}
          caption={stats.accept_rate == null ? t("stats.noDecided") : undefined}
        />
        <Tile label={t("stats.findings", { days })} value={String(stats.findings)} />
      </div>

      <div style={s.panels}>
        <section style={s.panel}>
          <h4 style={s.panelTitle}>
            <Icon.Cpu size={13} />
            {t("stats.agentsTitle")}
          </h4>
          {stats.agents.length === 0 ? (
            <div style={s.muted}>{t("stats.notLinked")}</div>
          ) : (
            stats.agents.map((a) => (
              <div key={a.id} style={s.agentRow}>
                <span style={s.agentName}>{a.name}</span>
                <Link
                  href={`/agents/${a.id}?tab=skills`}
                  style={s.open}
                  aria-label={t("stats.openAgent", { name: a.name })}
                >
                  {t("stats.open")}
                </Link>
              </div>
            ))
          )}
        </section>
        <section style={s.panel}>
          <h4 style={s.panelTitle}>
            <Icon.Tag size={13} />
            {t("stats.byCategory")}
          </h4>
          {slices.length === 0 ? (
            <EmptyState icon="BarChart" title={t("stats.noFindings", { days })} />
          ) : (
            <CategoryDonut slices={slices} />
          )}
        </section>
      </div>

      <p style={s.note}>{t("stats.note", { days })}</p>
    </div>
  );
}
