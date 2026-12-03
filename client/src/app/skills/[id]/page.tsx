/* /skills/[id] — skill editor next to the skill list. The tab lives in ?tab=;
   leaving (tab, another skill, create) asks first when Config is unsaved (C6). */
"use client";

import React from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { EmptyState, ErrorState, Skeleton } from "@devdigest/ui";
import { useSkill } from "@/lib/hooks/skills";
import { ApiError } from "@/lib/api";
import { SkillsShell, useLeaveGuard } from "../_components/SkillsShell";
import { SkillEditor, resolveTab, type SkillTab } from "./_components/SkillEditor";

export default function SkillEditorPage() {
  const t = useTranslations("skills");
  const { id } = useParams<{ id: string }>();
  const search = useSearchParams();
  const router = useRouter();
  const { data: skill, isLoading, error, refetch } = useSkill(id);
  const { dirty, setDirty, confirmLeave } = useLeaveGuard(t("page.discardConfirm"));

  const tab = resolveTab(search.get("tab"));
  const navigate = (href: string) => {
    if (confirmLeave()) router.push(href);
  };
  const onTab = (next: SkillTab) => {
    if (confirmLeave()) router.replace(`/skills/${id}?tab=${next}`);
  };

  return (
    <SkillsShell activeId={id} tab={tab} navigate={navigate}>
      {isLoading ? (
        <div style={{ padding: 28, display: "flex", flexDirection: "column", gap: 16 }}>
          <Skeleton height={24} width={240} />
          <Skeleton height={240} />
        </div>
      ) : skill ? (
        <SkillEditor key={skill.id} skill={skill} tab={tab} onTab={onTab} dirty={dirty} onDirtyChange={setDirty} />
      ) : error instanceof ApiError && error.status === 404 ? (
        <EmptyState icon="Sparkles" title={t("editor.notFound.title")} body={t("editor.notFound.body")} />
      ) : (
        <ErrorState body={t("editor.loadError")} onRetry={() => refetch()} />
      )}
    </SkillsShell>
  );
}
