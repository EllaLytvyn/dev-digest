/* ConventionCard — one suggested rule: text (editable), category, decision mark,
   evidence (file:lines + code, opens GitHub), confidence, Accept / Reject. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, IconBtn, MonoLink, ProgressBar } from "@devdigest/ui";
import type { ConventionCandidate, ConventionPatch } from "@devdigest/shared";
import { COPIED_MS } from "./constants";
import { confidenceColor, evidenceLabel, evidenceUrl, nextDecision } from "./helpers";
import { RuleEditor } from "./RuleEditor";
import { s } from "./styles";

export function ConventionCard({
  candidate: c,
  repoFullName,
  defaultBranch,
  onPatch,
}: {
  candidate: ConventionCandidate;
  repoFullName: string;
  defaultBranch: string;
  onPatch: (patch: ConventionPatch) => void;
}) {
  const t = useTranslations("conventions.card");
  const [editing, setEditing] = React.useState(false);
  const [copied, setCopied] = React.useState(false);
  const rejected = !!c.rejected;
  const pct = Math.round(c.confidence * 100);
  const href = evidenceUrl(c, repoFullName, defaultBranch);

  const copy = () => {
    void navigator.clipboard?.writeText(c.evidence_snippet);
    setCopied(true);
    window.setTimeout(() => setCopied(false), COPIED_MS);
  };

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
            <div style={s.rule}>{c.rule}</div>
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

        <div style={s.evidence}>
          <div style={s.evidenceHeader}>
            <MonoLink href={href}>{evidenceLabel(c)}</MonoLink>
            <IconBtn icon={copied ? "Check" : "Copy"} label={copied ? t("copied") : t("copy")} size={26} onClick={copy} />
          </div>
          <a href={href} target="_blank" rel="noopener noreferrer" title={t("openOnGitHub")} style={s.codeLink}>
            <pre className="mono" style={s.code}>
              {c.evidence_snippet}
            </pre>
          </a>
        </div>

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
