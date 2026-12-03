/* EvidenceBlock — the code behind a rule. The path opens GitHub; a click on the code
   (or the pencil) edits it here. The server accepts only code that is in the file. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, Icon, IconBtn, MonoLink } from "@devdigest/ui";
import type { ConventionCandidate } from "@devdigest/shared";
import { CODE_MAX, CODE_ROWS_MAX, CODE_ROWS_MIN, COPIED_MS } from "./constants";
import { evidenceLabel, isSelectingText } from "./helpers";
import { s } from "./styles";

export function EvidenceBlock({
  candidate: c,
  href,
  onSave,
}: {
  candidate: ConventionCandidate;
  href: string;
  /** Rejects with the reason when the server refuses the code. */
  onSave: (snippet: string) => Promise<unknown>;
}) {
  const t = useTranslations("conventions.card");
  const [copied, setCopied] = React.useState(false);
  const [draft, setDraft] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  const copy = () => {
    void navigator.clipboard?.writeText(c.evidence_snippet);
    setCopied(true);
    window.setTimeout(() => setCopied(false), COPIED_MS);
  };
  const edit = () => {
    setError(null);
    setDraft(c.evidence_snippet);
  };
  const cancel = () => setDraft(null);
  const save = async () => {
    if (draft === null || !draft.trim()) return;
    if (draft === c.evidence_snippet) return cancel();
    setSaving(true);
    setError(null);
    try {
      await onSave(draft);
      setDraft(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape" && !saving) cancel();
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void save();
  };

  return (
    <div style={s.evidence}>
      <div style={s.evidenceHeader}>
        <span style={s.path} title={t("openOnGitHub")}>
          <MonoLink href={href}>{evidenceLabel(c)}</MonoLink>
          <Icon.ExternalLink size={12} style={s.pathIcon} />
        </span>
        <span style={s.evidenceActions}>
          {draft === null && <IconBtn icon="Edit" label={t("editCode")} size={26} onClick={edit} />}
          <IconBtn icon={copied ? "Check" : "Copy"} label={copied ? t("copied") : t("copy")} size={26} onClick={copy} />
        </span>
      </div>
      {draft === null ? (
        <pre
          className="mono"
          title={t("editCode")}
          style={s.code}
          onClick={() => {
            if (!isSelectingText()) edit();
          }}
        >
          {c.evidence_snippet}
        </pre>
      ) : (
        <div style={s.codeEditor}>
          <textarea
            className="mono"
            aria-label={t("codeLabel")}
            value={draft}
            rows={Math.min(CODE_ROWS_MAX, Math.max(CODE_ROWS_MIN, draft.split("\n").length + 1))}
            maxLength={CODE_MAX}
            wrap="off"
            spellCheck={false}
            autoFocus
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={onKeyDown}
            style={s.codeTextarea}
          />
          <div style={error ? s.codeError : s.codeHint} role={error ? "alert" : undefined}>
            {error ?? t("codeHint")}
          </div>
          <div style={s.editorActions}>
            <Button kind="primary" size="sm" icon="Check" disabled={!draft.trim()} loading={saving} onClick={() => void save()}>
              {saving ? t("saving") : t("save")}
            </Button>
            <Button kind="ghost" size="sm" disabled={saving} onClick={cancel}>
              {t("cancel")}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
