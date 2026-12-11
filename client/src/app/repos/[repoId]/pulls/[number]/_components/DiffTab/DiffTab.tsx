"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { SectionLabel, Button, Icon } from "@devdigest/ui";
import { DiffViewer, type DiffCommentApi, type DiffFindingApi, type DiffOrder } from "@/components/diff-viewer";
import { usePrComments, useCreatePrComment, usePrReviews, usePrRuns, useFindingAction } from "@/lib/hooks/reviews";
import { usePrSmartDiff } from "@/lib/hooks/smart-diff";
import { latestReviewFindings, latestReviews } from "@/lib/findings";
import { notify } from "@/lib/toast";
import type { PrFile } from "@devdigest/shared";
import { LARGE_PR_LINES } from "./constants";
import { s } from "./styles";

interface DiffTabProps {
  prId: string | null;
  filesCount: number;
  files: PrFile[];
  /** Inline commenting is offered only on open PRs (GitHub rejects otherwise). */
  canComment?: boolean;
}

export function DiffTab({ prId, filesCount, files, canComment }: DiffTabProps) {
  const t = useTranslations("prReview");
  const { data: comments } = usePrComments(prId);
  const { data: smartDiff } = usePrSmartDiff(prId);
  const { data: reviews } = usePrReviews(prId);
  const { data: runs } = usePrRuns(prId);
  const create = useCreatePrComment(prId);
  const findingAction = useFindingAction();
  const [order, setOrder] = React.useState<DiffOrder>("smart");
  // null = follow the default: shown when the latest review has findings, hidden otherwise.
  const [override, setOverride] = React.useState<boolean | null>(null);

  const latestFindings = latestReviewFindings(reviews ?? []);
  const showComments = override ?? latestFindings.length > 0;
  const commentCount = comments?.length ?? 0;
  const hasFindings = latestFindings.length > 0;
  const additions = files.reduce((n, f) => n + f.additions, 0);
  const deletions = files.reduce((n, f) => n + f.deletions, 0);
  // Tokens already spent on the reviews whose findings are shown; grouping itself calls no model.
  const shownRunIds = new Set(latestReviews(reviews ?? []).map((r) => r.run_id));
  const reviewTokens = (runs ?? [])
    .filter((r) => shownRunIds.has(r.run_id))
    .reduce((n, r) => n + (r.tokens_in ?? 0) + (r.tokens_out ?? 0), 0);
  const reviewNotRun = reviews !== undefined && reviews.length === 0;

  const commenting: DiffCommentApi = {
    comments: comments ?? [],
    canComment: !!canComment && !!prId,
    showComments,
    posting: create.isPending,
    onSubmit: async (input) => {
      try {
        const res = await create.mutateAsync(input);
        setOverride(true); // a just-posted comment shouldn't stay hidden
        return res;
      } catch (err) {
        notify.error(err instanceof Error ? err.message : "Couldn't post the comment to GitHub.");
        throw err;
      }
    },
  };

  const findings: DiffFindingApi = {
    findings: latestFindings,
    show: showComments,
    pendingId: findingAction.isPending ? (findingAction.variables?.findingId ?? null) : null,
    onAction: (f, action) => findingAction.mutate({ findingId: f.id, action, prId: prId ?? undefined }),
  };

  return (
    <section>
      <SectionLabel
        icon="Code"
        right={
          <div style={s.actions}>
            <div role="group" aria-label={t("smartDiff.orderLabel")} style={s.orderToggle}>
              <Button kind={order === "smart" ? "primary" : "ghost"} size="sm" aria-pressed={order === "smart"} onClick={() => setOrder("smart")}>
                {t("smartDiff.smartOrder")}
              </Button>
              <Button kind={order === "original" ? "primary" : "ghost"} size="sm" aria-pressed={order === "original"} onClick={() => setOrder("original")}>
                {t("smartDiff.originalOrder")}
              </Button>
            </div>
            {(hasFindings || commentCount > 0) && (
              <Button
                kind="ghost"
                size="sm"
                icon={showComments ? "EyeOff" : "Eye"}
                title={hasFindings && commentCount > 0 ? t("smartDiff.withComments", { count: commentCount }) : undefined}
                onClick={() => setOverride(!showComments)}
              >
                {hasFindings
                  ? t(showComments ? "smartDiff.hideFindings" : "smartDiff.showFindings", { count: latestFindings.length })
                  : t(showComments ? "smartDiff.hideComments" : "smartDiff.showComments", { count: commentCount })}
              </Button>
            )}
          </div>
        }
      >
        Files changed · {filesCount} files
      </SectionLabel>
      <div style={s.totals}>
        <span>{t("smartDiff.filesCount", { count: files.length })}</span>
        <span style={s.muted}>·</span>
        <span className="mono tnum">
          <span style={s.added}>+{additions}</span> <span style={s.deleted}>−{deletions}</span>
        </span>
      </div>
      <div style={s.tokens}>
        <Icon.Zap size={13} style={s.tokensIcon} />
        <span>{t("smartDiff.noNewTokens")}</span>
        {reviewTokens > 0 && <span>· {t("smartDiff.builtOn", { tokens: String(reviewTokens) })}</span>}
        {reviewNotRun && <span>· {t("smartDiff.reviewNotRun")}</span>}
      </div>
      {additions + deletions >= LARGE_PR_LINES && (
        <div role="note" style={s.largeBanner}>
          <Icon.AlertTriangle size={13} />
          {t("smartDiff.largeTitle", { lines: String(additions + deletions) })}
        </div>
      )}
      <DiffViewer
        files={files}
        commenting={commenting}
        findings={findings}
        smartDiff={smartDiff ?? null}
        order={order}
      />
    </section>
  );
}
