/* SkillCard — one skill in the /skills list (L1–L5): type-coloured icon, mono
   name, global enabled toggle, one-line description, type badge, source label,
   and the `N agents · X% pull · Y% accept` footer (null → "—", D10). */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Icon, Toggle } from "@devdigest/ui";
import type { Skill } from "@devdigest/shared";
import { SKILL_TYPE_COLOR, SOURCE_LABEL, acceptColor, formatRate } from "@/lib/skills";
import { SOURCE_ICON } from "./constants";
import { s } from "./styles";

export function SkillCard({
  skill,
  active,
  onOpen,
  onToggle,
}: {
  skill: Skill;
  active?: boolean;
  onOpen?: () => void;
  onToggle?: (enabled: boolean) => void;
}) {
  const t = useTranslations("skills");
  const color = SKILL_TYPE_COLOR[skill.type];
  const SourceIcon = Icon[SOURCE_ICON[skill.source]];
  return (
    <div onClick={onOpen} style={s.card(!!active, skill.enabled)} aria-current={active ? "true" : undefined}>
      <div style={s.headerRow}>
        <div style={s.iconBox(color)}>
          <Icon.Sparkles size={14} />
        </div>
        <span className="mono" style={s.name} title={skill.name}>
          {skill.name}
        </span>
        {onToggle && (
          // The toggle must not open the skill (L5); the <label> names the switch.
          <label style={s.toggle} onClick={(e) => e.stopPropagation()}>
            <span style={s.srOnly}>{t("card.toggle", { name: skill.name })}</span>
            <Toggle on={skill.enabled} onChange={onToggle} size={14} />
          </label>
        )}
      </div>
      <div style={s.description} title={skill.description}>
        {skill.description}
      </div>
      <div style={s.metaRow}>
        <Badge color={color} mono>
          {skill.type}
        </Badge>
        <span style={s.source}>
          <SourceIcon size={12} />
          {SOURCE_LABEL[skill.source]}
        </span>
      </div>
      <div style={s.footer}>
        <span>{t("card.agents", { count: skill.agent_count ?? 0 })}</span>
        <span style={s.dot}>·</span>
        <span>{t("card.pull", { rate: formatRate(skill.pull_rate) })}</span>
        <span style={s.dot}>·</span>
        <span style={s.rate(acceptColor(skill.accept_rate))}>
          {t("card.accept", { rate: formatRate(skill.accept_rate) })}
        </span>
      </div>
    </div>
  );
}
