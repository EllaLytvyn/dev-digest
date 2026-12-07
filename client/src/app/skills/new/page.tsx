/* /skills/new — create a skill: the editor with only an empty Config tab (C9). */
"use client";

import React from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { SkillsShell, useLeaveGuard } from "../_components/SkillsShell";
import { SkillEditor } from "../[id]/_components/SkillEditor";

export default function NewSkillPage() {
  const t = useTranslations("skills");
  const router = useRouter();
  const { dirty, setDirty, confirmLeave } = useLeaveGuard(t("page.discardConfirm"));
  return (
    <SkillsShell navigate={(href) => confirmLeave() && router.push(href)}>
      <SkillEditor skill={null} tab="config" onTab={() => {}} dirty={dirty} onDirtyChange={setDirty} />
    </SkillsShell>
  );
}
