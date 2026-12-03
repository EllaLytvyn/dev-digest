/* ConventionCard — one suggested rule: text (a click edits it), category, decision
   mark, evidence (EvidenceBlock), confidence, Accept / Reject. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, IconBtn, ProgressBar } from "@devdigest/ui";
import type { ConventionCandidate, ConventionPatch } from "@devdigest/shared";
import { EvidenceBlock } from "./EvidenceBlock";
import { confidenceColor, evidenceUrl, isSelectingText, nextDecision } from "./helpers";
import { RuleEditor } from "./RuleEditor";
import { s } from "./styles";

export function ConventionCard({
  candidate: c,
  repoFullName,
  defaultBranch,
  onPatch,
  onSaveEvidence,
}: {
  candidate: ConventionCandidate;
  repoFullName: string;
  defaultBranch: string;
  onPatch: (patch: ConventionPatch) => void;
  onSaveEvidence: (snippet: string) => Promise<unknown>;
}) {
  const t = useTranslations("conventions.card");
  const [editing, setEditing] = React.useState(false);
  const rejected = !!c.rejected;
  const pct = Math.round(c.confidence * 100);
  const href = evidenceUrl(c, repoFullName, defaultBranch);

  return (
    <article aria-label={c.rule} style={s.card(c.accepted)}>
      <div style={s.main(rejected)}>
        {editing ? (
          <RuleEditor
            rule={c.rule}
            onCancel={() => setEditing(false)}
            onSave={(rule) => {
              setEditing(false);
              if (rule !== c.rule) onPatch({ rule });
            }}
          />
        ) : (
          <div style={s.ruleRow}>
            <div
              title={t("edit")}
              style={s.rule}
              onClick={() => {
                if (!isSelectingText()) setEditing(true);
              }}
            >
              {c.rule}
            </div>
            <IconBtn icon="Edit" label={t("edit")} size={26} onClick={() => setEditing(true)} />
          </div>
        )}
        <div style={s.badges}>
          {c.category && <Badge color="var(--text-muted)">{c.category}</Badge>}
          {c.accepted && (
            <Badge color="var(--ok)" bg="var(--ok-bg)" icon="Check">
              {t("accepted")}
            </Badge>
          )}
          {rejected && <Badge icon="X">{t("rejected")}</Badge>}
        </div>

        <EvidenceBlock candidate={c} href={href} onSave={onSaveEvidence} />

        <div style={s.confidence}>
          <span>{t("confidence")}</span>
          <div style={s.bar}>
            <ProgressBar value={pct} color={confidenceColor(pct)} height={5} />
          </div>
          <span className="tnum" style={s.pct}>
            {pct}%
          </span>
        </div>
      </div>

      <div style={s.actions}>
        <Button
          kind={c.accepted ? "primary" : "secondary"}
          icon="Check"
          full
          aria-pressed={c.accepted}
          onClick={() => onPatch({ decision: nextDecision(c, "accepted") })}
        >
          {c.accepted ? t("accepted") : t("accept")}
        </Button>
        <Button
          kind="ghost"
          icon="X"
          full
          aria-pressed={rejected}
          style={rejected ? s.rejectActive : undefined}
          onClick={() => onPatch({ decision: nextDecision(c, "rejected") })}
        >
          {t("reject")}
        </Button>
      </div>
    </article>
  );
}
