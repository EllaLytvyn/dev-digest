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
    <section>
      <div style={s.intentHeader}>
        <SectionLabel icon="Target">{t("title")}</SectionLabel>
        <Button
          kind="ghost"
          size="sm"
          icon="RefreshCw"
          loading={recompute.isPending}
          disabled={!prId || recompute.isPending}
          onClick={() => recompute.mutate()}
        >
          {t("recompute")}
        </Button>
      </div>

      {isLoading ? (
        <div role="status" aria-label={t("loading")}>
          <Skeleton height={72} />
        </div>
      ) : isError || !data ? (
        <div role="alert">
          <ErrorState title={t("errorTitle")} onRetry={() => refetch()} />
        </div>
      ) : (
        <div style={s.intentBox}>
          <blockquote style={s.intentSummary}>{data.intent}</blockquote>
          <div style={s.intentLists}>
            <ScopeList label={t("inScope")} items={data.in_scope} kind="in" />
            <ScopeList label={t("outOfScope")} items={data.out_of_scope} kind="out" />
          </div>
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
            {kind === "in" ? <Icon.Check size={13} /> : <Icon.X size={13} />}
            <span>{item}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
