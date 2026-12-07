/* /skills — the skill list with an empty "Select a skill" detail pane. */
"use client";

import React from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { EmptyState } from "@devdigest/ui";
import { SkillsShell } from "./_components/SkillsShell";

export default function SkillsPage() {
  const t = useTranslations("skills");
  const router = useRouter();
  return (
    <SkillsShell navigate={(href) => router.push(href)}>
      <EmptyState icon="Sparkles" title={t("page.selectPrompt.title")} body={t("page.selectPrompt.body")} />
    </SkillsShell>
  );
}
