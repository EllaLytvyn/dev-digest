"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { SectionLabel, Button } from "@devdigest/ui";
import { DiffViewer, type DiffCommentApi, type DiffFindingApi, type DiffOrder } from "@/components/diff-viewer";
import { usePrComments, useCreatePrComment, usePrReviews, useFindingAction } from "@/lib/hooks/reviews";
import { usePrSmartDiff } from "@/lib/hooks/smart-diff";
import { latestReviewFindings } from "@/lib/findings";
import { notify } from "@/lib/toast";
import type { PrFile } from "@devdigest/shared";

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
  const create = useCreatePrComment(prId);
  const findingAction = useFindingAction();
  const [order, setOrder] = React.useState<DiffOrder>("smart");
  // null = follow the default: shown when the latest review has findings, hidden otherwise.
  const [override, setOverride] = React.useState<boolean | null>(null);

  const latestFindings = latestReviewFindings(reviews ?? []);
  const showComments = override ?? latestFindings.length > 0;
  const commentCount = (comments?.length ?? 0) + latestFindings.length;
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
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <div role="group" aria-label={t("smartDiff.orderLabel")} style={{ display: "flex", gap: 4 }}>
              <Button kind="ghost" size="sm" active={order === "smart"} aria-pressed={order === "smart"} onClick={() => setOrder("smart")}>
                {t("smartDiff.smartOrder")}
              </Button>
              <Button kind="ghost" size="sm" active={order === "original"} aria-pressed={order === "original"} onClick={() => setOrder("original")}>
                {t("smartDiff.originalOrder")}
              </Button>
            </div>
            {commentCount > 0 && (
              <Button
                kind="ghost"
                size="sm"
                icon={showComments ? "EyeOff" : "Eye"}
                onClick={() => setOverride(!showComments)}
              >
                {t(showComments ? "smartDiff.hideComments" : "smartDiff.showComments", { count: commentCount })}
              </Button>
            )}
          </div>
        }
      >
        Files changed · {filesCount} files
      </SectionLabel>
      {reviewNotRun && <p>{t("smartDiff.reviewNotRun")}</p>}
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
