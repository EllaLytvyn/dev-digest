"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, ErrorState, SectionLabel, Skeleton } from "@devdigest/ui";
import type { PrBlast } from "@devdigest/shared";
import { useBlast } from "@/lib/hooks/blast";
import { BlastGraphDialog } from "./BlastGraphDialog";
import { BlastStats } from "./BlastStats";
import { BlastTree } from "./BlastTree";
import { IndexNotice } from "./IndexNotice";
import { PriorPrs } from "./PriorPrs";
import { USABLE_REASON } from "./constants";
import { blastTotals } from "./helpers";
import { s } from "./styles";

interface BlastCardProps {
  prId: string | null;
  repoId: string | null;
  repoFullName: string | null;
}

export function BlastCard({ prId, repoId, repoFullName }: BlastCardProps) {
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
          <BlastBody blast={data} prId={prId} repoId={repoId} repoFullName={repoFullName} />
          <hr style={s.divider} />
          <PriorPrs prId={prId} repoFullName={repoFullName} />
        </div>
      )}
    </section>
  );
}

interface BlastBodyProps extends BlastCardProps {
  blast: PrBlast;
}

function BlastBody({ blast, prId, repoId, repoFullName }: BlastBodyProps) {
  const t = useTranslations("blast");
  const [graphOpen, setGraphOpen] = React.useState(false);
  const closeGraph = React.useCallback(() => setGraphOpen(false), []);
  const { reason } = blast;
  const notice = reason ? <IndexNotice reason={reason} repoId={repoId} prId={prId} /> : null;

  // Unusable index: no counters, they would read as "zero impact".
  if (blast.degraded && reason !== USABLE_REASON) return notice;

  const partial = reason === USABLE_REASON;
  const totals = blastTotals(blast);

  if (blast.changed_symbols.length === 0 && blast.downstream.length === 0) {
    return (
      <>
        {notice}
        <p style={s.emptyBody}>{t("noSymbols")}</p>
      </>
    );
  }

  if (totals.callers === 0) {
    return (
      <>
        {notice}
        <p style={s.emptyBody}>
          {partial
            ? t("noDownstreamPartial")
            : t("noDownstream", { count: blast.changed_symbols.length || blast.downstream.length })}
        </p>
      </>
    );
  }

  return (
    <>
      {notice}
      <div style={s.statsRow}>
        <BlastStats totals={totals} />
        <Button
          kind="secondary"
          size="sm"
          icon="Workflow"
          aria-haspopup="dialog"
          aria-expanded={graphOpen}
          onClick={() => setGraphOpen(true)}
        >
          {t("view.graph")}
        </Button>
      </div>
      <BlastTree blast={blast} repoFullName={repoFullName} />
      {graphOpen && <BlastGraphDialog blast={blast} onClose={closeGraph} />}
    </>
  );
}
