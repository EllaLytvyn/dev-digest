/* ConfigTab — the skill's Configuration (§5). Enabled applies at once (C1); name,
   description, type and body are a draft saved with an optional
   version message (C2) — only changed fields are sent, and a content change bumps the
   version server-side. `skill = null` is /skills/new: POST with source 'manual'. */
"use client";

import React from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { Badge, Button, FormField, Icon, SelectInput, TextInput, Toggle } from "@devdigest/ui";
import type { Skill, SkillType } from "@devdigest/shared";
import { CodeTextarea } from "@/components/code-textarea";
import { useCreateSkill, useDeleteSkill, useUpdateSkill } from "@/lib/hooks/skills";
import { queryKeys } from "@/lib/hooks/keys";
import { useToast } from "@/lib/toast";
import { SKILL_TYPES, approxTokens, isImported } from "@/lib/skills";
import { BODY_ROWS, EMPTY_FIELDS, VERSION_MESSAGE_MAX } from "./constants";
import { changedFields, fieldsOf, isComplete, mergeSaved, type SkillFields } from "./helpers";
import { s } from "./styles";

export function ConfigTab({
  skill,
  onDirtyChange,
}: {
  skill: Skill | null;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const t = useTranslations("skills");
  const toast = useToast();
  const router = useRouter();
  const qc = useQueryClient();
  const save = useUpdateSkill();
  const toggle = useUpdateSkill();
  const create = useCreateSkill();
  const del = useDeleteSkill();

  // The draft is the saved skill overlaid with the user's edits, so a refetch
  // (save, enable toggle) shows through for every field the user didn't touch.
  const saved = skill ? fieldsOf(skill) : EMPTY_FIELDS;
  const [edits, setEdits] = React.useState<Partial<SkillFields>>({});
  const [message, setMessage] = React.useState("");
  const draft: SkillFields = { ...saved, ...edits };
  const patch = changedFields(saved, draft);
  const versionMessage = message.trim();
  // A version message alone is worth saving: it makes a new version with the same body.
  const dirty = Object.keys(patch).length > 0 || versionMessage !== "";
  const bodyDirty = patch.body !== undefined;
  const pending = save.isPending || create.isPending;

  const edit = <K extends keyof SkillFields>(field: K, value: SkillFields[K]) => {
    const next = { ...edits, [field]: value };
    setEdits(next);
    onDirtyChange(versionMessage !== "" || Object.keys(changedFields(saved, { ...saved, ...next })).length > 0);
  };
  const editMessage = (value: string) => {
    setMessage(value);
    onDirtyChange(value.trim() !== "" || Object.keys(patch).length > 0);
  };
  const reset = () => {
    setEdits({});
    setMessage("");
    onDirtyChange(false);
  };
  const discard = () => {
    reset();
    save.reset();
    create.reset();
  };

  const submit = () => {
    if (!skill) {
      create.mutate(
        { ...draft, name: draft.name.trim(), description: draft.description.trim(), source: "manual" },
        {
          onSuccess: (created) => {
            reset();
            toast.success(t("config.createdToast", { name: created.name }));
            router.push(`/skills/${created.id}?tab=config`);
          },
        },
      );
      return;
    }
    save.mutate(
      { id: skill.id, patch: { ...patch, ...(versionMessage ? { version_message: versionMessage } : {}) } },
      {
        onSuccess: (updated) => {
          qc.setQueryData<Skill>(queryKeys.skill(skill.id), (old) => mergeSaved(old, updated));
          reset();
          toast.success(t("config.savedToast", { version: updated.version }));
        },
      },
    );
  };

  const setEnabled = (enabled: boolean) => {
    if (!skill) return;
    toggle.mutate(
      { id: skill.id, patch: { enabled } },
      { onSuccess: (updated) => qc.setQueryData<Skill>(queryKeys.skill(skill.id), (old) => mergeSaved(old, updated)) },
    );
  };

  const remove = () => {
    if (!skill) return;
    const count = skill.agent_count ?? 0;
    if (!window.confirm(t("config.deleteConfirm", { name: skill.name, count }))) return;
    del.mutate(skill.id, {
      onSuccess: () => {
        onDirtyChange(false);
        toast.success(t("config.deletedToast", { name: skill.name }));
        router.push("/skills");
      },
    });
  };

  const tokens =
    !bodyDirty && skill?.body_tokens != null
      ? t("config.tokens", { count: skill.body_tokens })
      : t("config.approxTokens", { count: approxTokens(draft.body) });
  const error = (skill ? save.error : create.error)?.message;

  return (
    <div style={s.wrap}>
      <div style={s.header}>
        <h3 style={s.h3}>{t("config.title")}</h3>
        {skill && (
          <Badge icon="GitCommit" mono>
            {t("editor.version", { version: skill.version })}
          </Badge>
        )}
        {skill && (
          <label style={s.enabledLabel}>
            {t("config.enabled")}
            <Toggle on={skill.enabled} onChange={setEnabled} size={16} />
          </label>
        )}
      </div>

      {skill && isImported(skill.source) && !skill.enabled && (
        <div role="note" style={s.banner}>
          <Icon.AlertTriangle size={15} style={s.bannerIcon} />
          <span>{t("config.importedBanner")}</span>
        </div>
      )}

      <FormField label={t("config.name")} required>
        <TextInput
          mono
          aria-label={t("config.name")}
          value={draft.name}
          placeholder={t("config.namePlaceholder")}
          onChange={(v) => edit("name", v)}
        />
      </FormField>
      <FormField label={t("config.description")} required hint={t("config.descriptionHint")}>
        <TextInput aria-label={t("config.description")} value={draft.description} onChange={(v) => edit("description", v)} />
      </FormField>
      <FormField label={t("config.type")}>
        <SelectInput value={draft.type} options={SKILL_TYPES} onChange={(v) => edit("type", v as SkillType)} />
      </FormField>
      <FormField label={t("config.body")} required hint={skill ? t("config.bodyHint") : undefined}>
        <CodeTextarea
          aria-label={t("config.bodyLabel")}
          value={draft.body}
          onChange={(v) => edit("body", v)}
          rows={BODY_ROWS}
          header={
            <>
              <span style={s.fileName}>
                <Icon.FileText size={13} />
                <span className="mono">{`${draft.name.trim() || "skill"}.md`}</span>
                {bodyDirty && <Badge color="var(--warn)" bg="var(--warn-bg)">{t("config.unsaved")}</Badge>}
              </span>
              <span className="tnum" style={s.tokens}>
                {tokens}
              </span>
            </>
          }
        />
      </FormField>

      {skill && (
        <FormField label={t("config.versionMessage")} hint={t("config.versionMessageHint")}>
          <TextInput
            aria-label={t("config.versionMessage")}
            value={message}
            maxLength={VERSION_MESSAGE_MAX}
            placeholder={t("config.versionMessagePlaceholder")}
            onChange={editMessage}
          />
        </FormField>
      )}

      {error && (
        <div role="alert" style={s.error}>
          {error}
        </div>
      )}
      <div style={s.actions}>
        <Button kind="primary" icon="Check" onClick={submit} disabled={!dirty || !isComplete(draft)} loading={pending}>
          {skill ? (pending ? t("config.saving") : t("config.save")) : pending ? t("config.creating") : t("config.create")}
        </Button>
        <Button kind="ghost" onClick={discard} disabled={!dirty || pending}>
          {t("config.discard")}
        </Button>
      </div>

      {skill && (
        <div style={s.dangerZone}>
          <Button kind="danger" size="sm" icon="Trash" onClick={remove} loading={del.isPending}>
            {t("config.delete")}
          </Button>
        </div>
      )}
    </div>
  );
}
