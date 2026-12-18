"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button } from "@devdigest/ui";
import type { BlastDegradedReason } from "@devdigest/shared";
import { NO_RESYNC_REASONS, REASON_KEYS } from "./constants";
import { useResyncIndex } from "./useResyncIndex";
import { s } from "./styles";

interface IndexNoticeProps {
  reason: BlastDegradedReason;
  repoId: string | null;
  prId: string | null;
}

export function IndexNotice({ reason, repoId, prId }: IndexNoticeProps) {
  const t = useTranslations("blast");
  const { phase, start } = useResyncIndex(repoId, prId);
  const canResync = !NO_RESYNC_REASONS.includes(reason) && !!repoId;
  // "done" comes after the card refetched; a notice that is still here means the index is still not complete.
  const message = phase === "idle" ? null : t(`resync.${phase}`);

  return (
    <div style={s.notice}>
      <Badge icon="AlertTriangle" color="var(--warn)" bg="var(--warn-bg)">
        {reason === "index_partial" ? t("badge.partial") : t("badge.unavailable")}
      </Badge>
      <p style={s.noticeText}>{t(`reason.${REASON_KEYS[reason]}`)}</p>
      {canResync && (
        <Button size="sm" icon="RefreshCw" loading={phase === "running"} disabled={phase === "running"} onClick={start}>
          {t("resync.action")}
        </Button>
      )}
      <p role="status" aria-live="polite" style={s.noticeStatus}>
        {message}
      </p>
    </div>
  );
}
