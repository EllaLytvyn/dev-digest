/* CreateSkillModal — turn accepted conventions into a skill (type convention,
   source extracted). Nothing is saved until "Create skill"; closing with edits asks first. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, Checkbox, FormField, Icon, Modal, SelectInput, TextInput, Toggle } from "@devdigest/ui";
import type { ConventionCandidate, Skill, SkillType } from "@devdigest/shared";
import { CodeTextarea } from "@/components/code-textarea";
import { useCreateSkill } from "@/lib/hooks/skills";
import { SKILL_TYPES, approxTokens } from "@/lib/skills";
import { BODY_ROWS, DESCRIPTION_MAX, MODAL_WIDTH, NAME_MAX } from "./constants";
import { useSkillForm } from "./useSkillForm";
import { s } from "./styles";

export function CreateSkillModal({
  repoId,
  repoFullName,
  accepted,
  onClose,
  onCreated,
}: {
  repoId: string;
  repoFullName: string;
  accepted: ConventionCandidate[];
  onClose: () => void;
  onCreated: (skill: Skill) => void;
}) {
  const t = useTranslations("conventions.modal");
  const form = useSkillForm(repoId, accepted);
  const create = useCreateSkill();
  const { fields, ids } = form;

  const close = () => {
    if (create.isPending) return;
    if (form.dirty && !window.confirm(t("discardConfirm"))) return;
    onClose();
  };
  const toggle = (id: string, included: boolean) => {
    if (form.textEdited && !window.confirm(t("rebuildConfirm"))) return;
    form.toggle(id, included);
  };
  const save = () =>
    create.mutate(
      {
        name: fields.name,
        description: fields.description.trim(),
        type: fields.type,
        body: fields.body,
        source: "extracted",
        enabled: fields.enabled,
        evidence_files: form.evidenceFiles,
      },
      { onSuccess: onCreated },
    );

  const nameHint = !form.nameValid && fields.name !== "" ? (
    <span style={s.hintError}>{t("nameInvalid")}</span>
  ) : form.nameTaken ? (
    t("nameTaken")
  ) : (
    t("nameHint")
  );
  const error = create.error ?? form.draftError;

  const footer = (
    <div style={s.footer}>
      <span style={s.savedAs}>
        <Icon.GitCommit size={14} />
        {t("savedAs")}
      </span>
      <Button kind="ghost" onClick={close} disabled={create.isPending}>
        {t("cancel")}
      </Button>
      <Button
        kind="primary"
        icon="Sparkles"
        onClick={save}
        loading={create.isPending}
        disabled={!form.ready || !form.valid}
      >
        {create.isPending ? t("creating") : t("create")}
      </Button>
    </div>
  );

  return (
    <Modal
      width={MODAL_WIDTH}
      title={t("title")}
      subtitle={<span className="mono">{fields.name}</span>}
      onClose={close}
      footer={footer}
    >
      <div style={s.body}>
        <div style={s.banner}>
          <Icon.Wrench size={15} style={s.bannerIcon} />
          <span>
            {t.rich("banner", {
              count: ids.length,
              b: (chunks) => <strong style={s.strong}>{chunks}</strong>,
              repo: () => (
                <span className="mono" style={s.repo}>
                  {repoFullName}
                </span>
              ),
            })}
          </span>
        </div>

        {accepted.length > 1 && (
          <FormField label={t("include")} hint={t("includeHint")}>
            <div style={s.include}>
              {accepted.map((c) => (
                <Checkbox
                  key={c.id}
                  checked={ids.includes(c.id)}
                  onChange={(on) => toggle(c.id, on)}
                  label={c.rule}
                />
              ))}
            </div>
          </FormField>
        )}

        <FormField label={t("name")} required hint={nameHint}>
          <TextInput
            mono
            aria-label={t("name")}
            aria-invalid={!form.nameValid}
            maxLength={NAME_MAX}
            value={fields.name}
            onChange={form.setName}
          />
        </FormField>
        <FormField label={t("description")} required>
          <TextInput
            aria-label={t("description")}
            maxLength={DESCRIPTION_MAX}
            value={fields.description}
            onChange={(v) => form.set("description", v)}
          />
        </FormField>
        <div style={s.row}>
          <FormField label={t("type")}>
            <SelectInput value={fields.type} options={SKILL_TYPES} onChange={(v) => form.set("type", v as SkillType)} />
          </FormField>
          <FormField label={t("enabled")} hint={t("enabledHint")}>
            <label style={s.toggle}>
              <span style={s.srOnly}>{t("enabled")}</span>
              <Toggle on={fields.enabled} onChange={(v) => form.set("enabled", v)} size={16} />
            </label>
          </FormField>
        </div>
        <FormField label={t("body")} required>
          <CodeTextarea
            aria-label={t("bodyLabel")}
            value={fields.body}
            onChange={(v) => form.set("body", v)}
            rows={BODY_ROWS}
            header={
              <>
                <span style={s.fileName}>
                  <Icon.FileText size={13} />
                  <span className="mono">{`${fields.name || "skill"}.md`}</span>
                  <Badge>{t("unsaved")}</Badge>
                </span>
                <span className="tnum" style={s.tokens}>
                  {t("tokens", { count: approxTokens(fields.body) })}
                </span>
              </>
            }
          />
        </FormField>

        {error && (
          <div role="alert" style={s.error}>
            {create.error ? error.message : `${t("loadError")} ${error.message}`}
          </div>
        )}
      </div>
    </Modal>
  );
}
