/* PreviewTab — the SAVED skill's body as a formatted page (§6). A body without its
   own heading gets the skill name as the title. The note below says what else the
   agent receives. Rendered with the safe <Markdown> (no raw HTML, images inert). */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon, Markdown } from "@devdigest/ui";
import type { Skill } from "@devdigest/shared";
import { previewDocument } from "@/lib/skills";
import { s } from "./styles";

export function PreviewTab({ skill }: { skill: Skill }) {
  const t = useTranslations("skills");
  return (
    <div style={s.wrap}>
      <h3 style={s.h3}>{t("preview.title")}</h3>
      <p style={s.subtitle}>{t("preview.subtitle")}</p>
      {!skill.enabled && (
        <div role="note" style={s.note}>
          <Icon.EyeOff size={14} />
          {t("preview.disabledNote")}
        </div>
      )}
      <div style={s.block}>
        <Markdown variant="document">{previewDocument(skill)}</Markdown>
      </div>
      <p style={s.footnote}>{t("preview.footnote")}</p>
    </div>
  );
}
