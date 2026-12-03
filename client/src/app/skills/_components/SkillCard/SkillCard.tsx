/* SkillCard — one skill in the /skills list (L1–L5): name, type badge, enabled
   toggle and delete; one-line description; `Source · vN`; agents chip with the
   pull and accept rates (null → "—", D10). */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Icon, Toggle } from "@devdigest/ui";
import type { Skill } from "@devdigest/shared";
import { SKILL_TYPE_COLOR, SOURCE_LABEL, formatRate } from "@/lib/skills";
import { SKILL_TYPE_BG } from "./constants";
import { s } from "./styles";

export function SkillCard({
  skill,
  active,
  deleting,
  onOpen,
  onToggle,
  onDelete,
}: {
  skill: Skill;
  active?: boolean;
  deleting?: boolean;
  onOpen?: () => void;
  onToggle?: (enabled: boolean) => void;
  onDelete?: () => void;
}) {
  const t = useTranslations("skills");
  return (
    <div onClick={onOpen} style={s.card(!!active, skill.enabled)} aria-current={active ? "true" : undefined}>
      <div style={s.headerRow}>
        <span style={s.name} title={skill.name}>
          {skill.name}
        </span>
        <Badge color={SKILL_TYPE_COLOR[skill.type]} bg={SKILL_TYPE_BG[skill.type]} style={s.type}>
          {skill.type}
        </Badge>
        {onToggle && (
          // The toggle must not open the skill (L5); the <label> names the switch.
          <label style={s.toggle} onClick={(e) => e.stopPropagation()}>
            <span style={s.srOnly}>{t("card.toggle", { name: skill.name })}</span>
            <Toggle on={skill.enabled} onChange={onToggle} size={14} />
          </label>
        )}
        {onDelete && (
          <button
            type="button"
            title={t("card.delete", { name: skill.name })}
            aria-label={t("card.delete", { name: skill.name })}
            disabled={deleting}
            onClick={(e) => {
              e.stopPropagation();
              onDelete();
            }}
            style={s.delete(!!deleting)}
          >
            <Icon.Trash size={14} />
          </button>
        )}
      </div>
      <div style={s.description} title={skill.description}>
        {skill.description}
      </div>
      <div style={s.source}>{`${SOURCE_LABEL[skill.source]} · ${t("editor.version", { version: skill.version })}`}</div>
      <div style={s.footer}>
        <Badge icon="Cpu" color="var(--text-primary)" style={s.agents}>
          {t("card.agents", { count: skill.agent_count ?? 0 })}
        </Badge>
        <span>{t("card.pull", { rate: formatRate(skill.pull_rate) })}</span>
        <span>{t("card.accept", { rate: formatRate(skill.accept_rate) })}</span>
      </div>
    </div>
  );
}
