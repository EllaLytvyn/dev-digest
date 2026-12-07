/* SkillEditor — right pane of /skills/[id] and /skills/new (§4): header (icon,
   name, type badge, v{version}, disabled "Run on evals") and the tab bar with
   Config · Preview · Evals (disabled, L06) · Stats · Versions. `skill = null`
   is create mode: only Config. Config's unsaved state is lifted to the page
   (`dirty`) so tab/skill switches can confirm and Versions can block Restore. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, Icon } from "@devdigest/ui";
import type { Skill } from "@devdigest/shared";
import { SKILL_TYPE_COLOR } from "@/lib/skills";
import { EditorTabs } from "./_components/EditorTabs";
import { ConfigTab } from "./_components/ConfigTab";
import { PreviewTab } from "./_components/PreviewTab";
import { StatsTab } from "./_components/StatsTab";
import { VersionsTab } from "./_components/VersionsTab";
import { NEW_SKILL_TABS, SKILL_TABS, type SkillTab } from "./constants";
import { s } from "./styles";

export function SkillEditor({
  skill,
  tab,
  onTab,
  dirty,
  onDirtyChange,
}: {
  skill: Skill | null;
  tab: SkillTab;
  onTab: (tab: SkillTab) => void;
  dirty: boolean;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const t = useTranslations("skills");
  const evalsTip = t("editor.evalsTooltip");
  const tabs = (skill ? SKILL_TABS : NEW_SKILL_TABS).map((tb) => ({
    ...tb,
    label: t(`editor.tabs.${tb.key}`),
    title: tb.disabled ? evalsTip : undefined,
  }));
  const active: SkillTab = skill ? tab : "config";
  const color = skill ? SKILL_TYPE_COLOR[skill.type] : "var(--text-muted)";

  return (
    <>
      <div style={s.header}>
        <Icon.Sparkles size={18} style={{ color, flexShrink: 0 }} />
        <h2 className={skill ? "mono" : undefined} style={s.name}>
          {skill ? skill.name : t("editor.newTitle")}
        </h2>
        {skill && (
          <>
            <Badge color={color} mono>
              {skill.type}
            </Badge>
            <Badge icon="GitCommit" mono>
              {t("editor.version", { version: skill.version })}
            </Badge>
            <span style={s.right} title={evalsTip}>
              <Button kind="secondary" size="sm" icon="Play" disabled>
                {t("editor.runOnEvals")}
              </Button>
            </span>
          </>
        )}
      </div>
      <div style={s.tabsBar}>
        <EditorTabs tabs={tabs} value={active} onChange={(k) => onTab(k as SkillTab)} />
      </div>
      <div style={s.body}>
        {active === "config" && <ConfigTab key={skill?.id ?? "new"} skill={skill} onDirtyChange={onDirtyChange} />}
        {skill && active === "preview" && <PreviewTab skill={skill} />}
        {skill && active === "stats" && <StatsTab skillId={skill.id} />}
        {skill && active === "versions" && <VersionsTab skill={skill} restoreBlocked={dirty} />}
      </div>
    </>
  );
}
