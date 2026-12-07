/* SkillRow — one skill in the agent's Skills tab: ≡ handle, link checkbox,
   name (→ /skills/[id]), a "Disabled — turn on in Skills" link when linked but disabled, type badge.
   Presentational: ordering and saving live in SkillsTab. */
"use client";

import React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Badge, Checkbox, Icon } from "@devdigest/ui";
import { SKILL_TYPE_COLOR } from "@/lib/skills";
import type { SkillRow as Row } from "../../helpers";
import { s } from "./styles";

export function SkillRow({
  row,
  reorderable,
  dropTarget,
  dragging,
  onToggle,
  onMove,
  rowProps,
  handleProps,
  ref,
}: {
  row: Row;
  /** Linked and no filter active: drag + Alt+↑/↓ allowed. */
  reorderable: boolean;
  dropTarget: boolean;
  dragging: boolean;
  onToggle: (linked: boolean) => void;
  onMove: (delta: -1 | 1) => void;
  rowProps?: React.HTMLAttributes<HTMLElement>;
  handleProps?: React.HTMLAttributes<HTMLElement> & { draggable: true };
  ref?: React.Ref<HTMLLIElement>;
}) {
  const t = useTranslations("agents");
  const { skill, linked } = row;

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!reorderable || !e.altKey) return;
    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      onMove(e.key === "ArrowUp" ? -1 : 1);
    }
  };

  return (
    <li
      ref={ref}
      tabIndex={reorderable ? 0 : undefined}
      aria-keyshortcuts={reorderable ? "Alt+ArrowUp Alt+ArrowDown" : undefined}
      aria-label={skill.name}
      onKeyDown={onKeyDown}
      style={s.row(dropTarget, dragging)}
      {...(reorderable ? rowProps : undefined)}
    >
      <span
        aria-hidden
        title={reorderable ? t("skills.dragHandle") : undefined}
        style={s.handle(reorderable)}
        {...(reorderable ? handleProps : undefined)}
      >
        <Icon.Menu size={14} />
      </span>
      <Checkbox
        checked={linked}
        onChange={onToggle}
        label={<span style={s.srOnly}>{t("skills.linkLabel", { name: skill.name })}</span>}
      />
      <Link href={`/skills/${skill.id}`} className="mono" style={s.name(linked)}>
        {skill.name}
      </Link>
      <span style={s.badges}>
        {linked && !skill.enabled && (
          <Link
            href={`/skills/${skill.id}?tab=config`}
            title={t("skills.disabledTitle")}
            aria-label={t("skills.disabledLinkLabel", { name: skill.name })}
            style={s.disabledLink}
          >
            <Badge color="var(--warn)" bg="var(--warn-bg)" icon="AlertTriangle">
              {t("skills.disabledLink")}
            </Badge>
          </Link>
        )}
        <Badge color={SKILL_TYPE_COLOR[skill.type]}>{skill.type}</Badge>
      </span>
    </li>
  );
}
