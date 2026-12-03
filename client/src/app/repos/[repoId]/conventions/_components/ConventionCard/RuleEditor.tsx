/* RuleEditor — edit one rule in place. Enter saves, Escape cancels; an empty rule can't be saved. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import { RULE_MAX } from "./constants";
import { s } from "./styles";

export function RuleEditor({
  rule,
  onSave,
  onCancel,
}: {
  rule: string;
  onSave: (rule: string) => void;
  onCancel: () => void;
}) {
  const t = useTranslations("conventions.card");
  const [text, setText] = React.useState(rule);
  const value = text.replace(/\s+/g, " ").trim();

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") onCancel();
    if (e.key === "Enter" && !e.nativeEvent.isComposing) {
      e.preventDefault(); // a rule is one line
      if (value) onSave(value);
    }
  };

  return (
    <div style={s.editor}>
      <textarea
        aria-label={t("ruleLabel")}
        value={text}
        rows={3}
        maxLength={RULE_MAX}
        autoFocus
        onChange={(e) => setText(e.target.value)}
        onKeyDown={onKeyDown}
        style={s.textarea}
      />
      <div style={s.editorActions}>
        <Button kind="primary" size="sm" icon="Check" disabled={!value} onClick={() => onSave(value)}>
          {t("save")}
        </Button>
        <Button kind="ghost" size="sm" onClick={onCancel}>
          {t("cancel")}
        </Button>
      </div>
    </div>
  );
}
