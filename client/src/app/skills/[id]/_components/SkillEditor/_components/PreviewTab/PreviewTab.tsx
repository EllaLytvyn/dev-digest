/* PreviewTab — the SAVED skill rendered exactly as the prompt block the
   reviewing agent receives (§6): `### name`, description, body — via
   renderSkillBlock, the mirror of the server's renderSkill. Rendered with the
   safe <Markdown> (no raw HTML, images inert). */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon, Markdown } from "@devdigest/ui";
import type { Skill } from "@devdigest/shared";
import { renderSkillBlock } from "@/lib/skills";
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
        <Markdown>{renderSkillBlock(skill)}</Markdown>
      </div>
    </div>
  );
}
