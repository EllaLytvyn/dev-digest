/* SkillsShell — the /skills master-detail frame shared by /skills,
   /skills/new and /skills/[id]: app shell + breadcrumb, the skill list on the
   left and the page's detail pane (children) on the right. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { AppShell } from "@/components/app-shell";
import { SkillsList } from "../SkillsList";
import { s } from "./styles";

export function SkillsShell({
  activeId,
  tab = "config",
  navigate,
  children,
}: {
  activeId?: string;
  tab?: string;
  navigate: (href: string) => void;
  children: React.ReactNode;
}) {
  const t = useTranslations("skills");
  return (
    <AppShell crumb={[{ label: t("page.crumbLab") }, { label: t("page.crumbSkills"), href: "/skills" }]}>
      <div style={s.split}>
        <SkillsList activeId={activeId} tab={tab} navigate={navigate} />
        <div style={s.detail}>{children}</div>
      </div>
    </AppShell>
  );
}
