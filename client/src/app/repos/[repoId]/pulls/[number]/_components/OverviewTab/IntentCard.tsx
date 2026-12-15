"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, ErrorState, Icon, SectionLabel, Skeleton } from "@devdigest/ui";
import { useIntent, useRecomputeIntent } from "@/lib/hooks/intent";
import { s } from "./styles";

interface IntentCardProps {
  prId: string | null;
}

export function IntentCard({ prId }: IntentCardProps) {
  const t = useTranslations("intent");
  const { data, isLoading, isError, refetch } = useIntent(prId);
  const recompute = useRecomputeIntent(prId);

  return (
    <section style={s.column}>
      <SectionLabel icon="Target">{t("title")}</SectionLabel>

      {isLoading ? (
        <div role="status" aria-label={t("loading")}>
          <Skeleton height={72} />
        </div>
      ) : isError || data === undefined ? (
        <ErrorState title={t("errorTitle")} onRetry={() => refetch()} />
      ) : (
        <div style={s.card}>
          {data === null ? (
            <>
              <div style={s.emptyTitle}>{t("emptyTitle")}</div>
              <p style={s.emptyBody}>{t("emptyBody")}</p>
            </>
          ) : (
            <>
              <blockquote style={s.intentSummary}>{data.intent}</blockquote>
              <div style={s.intentLists}>
                <ScopeList label={t("inScope")} items={data.in_scope} kind="in" />
                <ScopeList label={t("outOfScope")} items={data.out_of_scope} kind="out" />
              </div>
            </>
          )}
          <Button
            kind="tertiary"
            size="sm"
            icon="RefreshCw"
            style={s.intentAction}
            loading={recompute.isPending}
            disabled={!prId}
            onClick={() => recompute.mutate()}
          >
            {t(data === null ? "run" : "recompute")}
          </Button>
        </div>
      )}
    </section>
  );
}

function ScopeList({ label, items, kind }: { label: string; items: string[]; kind: "in" | "out" }) {
  if (items.length === 0) return null;
  return (
    <div>
      <div style={kind === "in" ? s.scopeLabelIn : s.scopeLabelOut}>{label}</div>
      <ul style={s.scopeList}>
        {items.map((item, i) => (
          <li key={`${i}-${item}`} style={s.scopeItem}>
            {kind === "in" ? <Icon.Check size={13} style={s.scopeIcon} /> : <Icon.X size={13} style={s.scopeIcon} />}
            <span>{item}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
