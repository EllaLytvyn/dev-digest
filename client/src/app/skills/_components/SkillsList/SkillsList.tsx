/* SkillsList — left column of /skills (§3): heading, Add Skill ▾ (create /
   import), client-side search and the skill cards. Navigation goes through the
   `navigate` prop so the page can guard unsaved editor changes (C6). */
"use client";

import React from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button, Dropdown, EmptyState, ErrorState, Icon, Skeleton } from "@devdigest/ui";
import type { Skill } from "@devdigest/shared";
import { useDeleteSkill, useSkills, useUpdateSkill } from "@/lib/hooks/skills";
import { useToast } from "@/lib/toast";
import { SkillCard } from "../SkillCard";
import { ImportSkillModal } from "../ImportSkillModal";
import { filterSkills } from "./helpers";
import { s } from "./styles";

export function SkillsList({
  activeId,
  tab,
  navigate,
}: {
  activeId?: string;
  /** Current editor tab, kept when switching skills (L6). */
  tab: string;
  navigate: (href: string) => void;
}) {
  const t = useTranslations("skills");
  const toast = useToast();
  const router = useRouter();
  const { data: skills, isLoading, isError, refetch } = useSkills();
  const update = useUpdateSkill();
  const del = useDeleteSkill();
  const [search, setSearch] = React.useState("");
  const [importing, setImporting] = React.useState(false);

  const list = filterSkills(skills ?? [], search);
  const create = () => navigate("/skills/new");
  const openImport = () => setImporting(true);
  const onImported = (skill: Skill) => {
    setImporting(false);
    toast.success(t("import.importedToast", { name: skill.name }));
    navigate(`/skills/${skill.id}?tab=config`);
  };

  const remove = (skill: Skill) => {
    if (!window.confirm(t("config.deleteConfirm", { name: skill.name, count: skill.agent_count ?? 0 }))) return;
    del.mutate(skill.id, {
      onSuccess: () => {
        toast.success(t("config.deletedToast", { name: skill.name }));
        // Not `navigate`: the open editor's unsaved edits went with the skill, so don't ask about them.
        if (skill.id === activeId) router.push("/skills");
      },
    });
  };

  return (
    <div style={s.column}>
      {importing && <ImportSkillModal onClose={() => setImporting(false)} onImported={onImported} />}
      <div style={s.top}>
        <div style={s.headerRow}>
          <h1 style={s.h1}>{t("page.heading")}</h1>
          <Dropdown
            width={240}
            align="right"
            trigger={
              <Button kind="primary" size="sm" icon="Plus" iconRight="ChevronDown">
                {t("page.addSkill")}
              </Button>
            }
            items={[
              { label: t("page.menu.create"), icon: "Edit", onClick: create },
              { label: t("page.menu.fromFile"), icon: "Upload", hint: t("page.menu.fromFileHint"), onClick: openImport },
            ]}
          />
        </div>
        <div style={s.search}>
          <Icon.Search size={13} style={s.searchIcon} />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t("page.searchPlaceholder")}
            aria-label={t("page.searchLabel")}
            style={s.searchInput}
          />
        </div>
      </div>
      <div style={s.list}>
        {isLoading && (
          <div style={s.skeletons}>
            <Skeleton height={112} />
            <Skeleton height={112} />
            <Skeleton height={112} />
          </div>
        )}
        {isError && <ErrorState body={t("page.loadError")} onRetry={() => refetch()} />}
        {skills && skills.length === 0 && (
          <>
            <EmptyState
              icon="Sparkles"
              title={t("page.empty.title")}
              body={t("page.empty.body")}
              cta={t("page.empty.create")}
              onCta={create}
            />
            <div style={s.emptyImport}>
              <Button kind="ghost" size="sm" icon="Upload" onClick={openImport}>
                {t("page.empty.import")}
              </Button>
            </div>
          </>
        )}
        {skills && skills.length > 0 && list.length === 0 && <div style={s.noMatch}>{t("page.noMatch")}</div>}
        {list.map((sk) => (
          <SkillCard
            key={sk.id}
            skill={sk}
            active={sk.id === activeId}
            onOpen={() => sk.id !== activeId && navigate(`/skills/${sk.id}?tab=${tab}`)}
            onToggle={(enabled) => update.mutate({ id: sk.id, patch: { enabled } })}
            deleting={del.isPending && del.variables === sk.id}
            onDelete={() => remove(sk)}
          />
        ))}
      </div>
    </div>
  );
}
