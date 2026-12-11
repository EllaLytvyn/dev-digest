/* FindingComment — a review finding rendered under its diff line (simplified
   FindingCard: severity, title, category, location, confidence, rationale, suggested fix, Accept/Dismiss).
   rationale/suggestion are untrusted LLM output → rendered only via Markdown. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import {
  Icon,
  SeverityBadge,
  CategoryTag,
  ConfidenceNum,
  Button,
  Markdown,
  type Category,
  type Severity,
} from "@devdigest/ui";
import type { FindingRecord } from "@devdigest/shared";
import { lineLabel } from "@/lib/findings";
import type { DiffFindingApi } from "../findings";
import { findingCommentStyles as fs, findingBorderFor } from "../styles";

export function FindingComment({ f, api }: { f: FindingRecord; api: DiffFindingApi }) {
  const t = useTranslations("prReview");
  const [expanded, setExpanded] = React.useState(true);
  const pending = api.pendingId === f.id;
  const accepted = !!f.accepted_at;
  const dismissed = !!f.dismissed_at;

  return (
    <div data-finding-id={f.id} style={findingBorderFor(f.severity)}>
      <button
        type="button"
        aria-expanded={expanded}
        aria-label={expanded ? t("smartDiff.collapseFinding") : t("smartDiff.expandFinding")}
        onClick={() => setExpanded((e) => !e)}
        style={fs.header}
      >
        <SeverityBadge severity={f.severity as Severity} compact />
        <span style={fs.headerMain}>
          <span style={fs.titleRow}>
            <span style={fs.title(dismissed)}>{f.title}</span>
            <CategoryTag category={f.category as Category} />
            {accepted && <span style={fs.tag}>{t("finding.accepted")}</span>}
            {dismissed && <span style={fs.tag}>{t("finding.dismissed")}</span>}
          </span>
          <span style={fs.metaRow}>
            <span className="mono" style={fs.location}>
              {f.file}:{lineLabel(f)}
            </span>
            <ConfidenceNum value={f.confidence} />
          </span>
        </span>
        <Icon.ChevronDown size={16} style={fs.chevron(expanded)} />
      </button>
      {expanded && (
        <div style={fs.body}>
          <div style={fs.prose}>
            <Markdown>{f.rationale}</Markdown>
          </div>
          {f.suggestion && (
            <div>
              <div style={fs.suggestionLabel}>{t("finding.suggestedFix")}</div>
              <div style={fs.prose}>
                <Markdown>{f.suggestion}</Markdown>
              </div>
            </div>
          )}
          <div style={fs.actions}>
            <Button
              kind="secondary"
              size="sm"
              icon="Check"
              disabled={pending}
              active={accepted}
              onClick={() => api.onAction(f, "accept")}
            >
              {t("finding.accept")}
            </Button>
            <Button
              kind="ghost"
              size="sm"
              icon="X"
              disabled={pending}
              active={dismissed}
              onClick={() => api.onAction(f, "dismiss")}
            >
              {t("finding.dismiss")}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
