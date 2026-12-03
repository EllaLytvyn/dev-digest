/* ImportSkillModal — import a skill from a .md / .zip file in two steps (§9):
   1) pick a file → POST /skills/import/preview (saves nothing);
   2) review + edit → "Save as disabled skill" → POST /skills (source
      'imported_file'; the server stores it disabled, D3).
   Back or closing the modal never creates anything (I3). */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, Icon, Modal } from "@devdigest/ui";
import type { Skill, SkillImportPreview } from "@devdigest/shared";
import { useCreateSkill, usePreviewSkillImport } from "@/lib/hooks/skills";
import { ApiError } from "@/lib/api";
import { PreviewStep, type ImportFields } from "./_components/PreviewStep";
import { IMPORT_ACCEPT, MAX_IMPORT_BYTES, VERSION_MESSAGE_MAX } from "./constants";
import { readFileAsBase64 } from "./helpers";
import { s } from "./styles";

interface Upload {
  filename: string;
  preview: SkillImportPreview;
}

export function ImportSkillModal({
  onClose,
  onImported,
}: {
  onClose: () => void;
  onImported: (skill: Skill) => void;
}) {
  const t = useTranslations("skills");
  const previewImport = usePreviewSkillImport();
  const create = useCreateSkill();
  const inputRef = React.useRef<HTMLInputElement>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [reading, setReading] = React.useState(false);
  const [upload, setUpload] = React.useState<Upload | null>(null);
  const [fields, setFields] = React.useState<ImportFields>({ name: "", type: "custom", description: "" });

  const pick = async (file: File) => {
    setError(null);
    if (file.size > MAX_IMPORT_BYTES) {
      setError(t("import.tooLarge", { name: file.name }));
      return;
    }
    setReading(true);
    let content_base64: string;
    try {
      content_base64 = await readFileAsBase64(file);
    } catch {
      setReading(false);
      setError(t("import.readError"));
      return;
    }
    previewImport.mutate(
      { filename: file.name, content_base64 },
      {
        onSuccess: (preview) => {
          setUpload({ filename: file.name, preview });
          setFields({ name: preview.name, type: preview.type, description: preview.description });
        },
        // I4: the reason (422) stays on step 1; another file can be chosen.
        onError: (e) => setError(e instanceof ApiError ? e.message : t("import.readError")),
        onSettled: () => setReading(false),
      },
    );
  };

  const save = () => {
    if (!upload) return;
    create.mutate(
      {
        name: fields.name.trim(),
        description: fields.description.trim(),
        type: fields.type,
        body: upload.preview.body,
        source: "imported_file",
        version_message: `Imported from ${upload.filename}`.slice(0, VERSION_MESSAGE_MAX),
      },
      { onSuccess: (skill) => onImported(skill) },
    );
  };

  const canSave = !!fields.name.trim() && !!fields.description.trim() && !create.isPending;

  const footer = upload ? (
    <div style={s.footer}>
      <Button kind="ghost" onClick={() => setUpload(null)} disabled={create.isPending}>
        {t("import.back")}
      </Button>
      <Button kind="primary" icon="Upload" onClick={save} disabled={!canSave} loading={create.isPending}>
        {create.isPending ? t("import.saving") : t("import.save")}
      </Button>
    </div>
  ) : undefined;

  return (
    <Modal width={680} title={t("import.title")} subtitle={t("import.subtitle")} onClose={onClose} footer={footer}>
      <div style={s.body}>
        {upload ? (
          <>
            <PreviewStep preview={upload.preview} fields={fields} onFields={setFields} />
            {create.error && <div style={s.error}>{create.error.message}</div>}
          </>
        ) : (
          <>
            <div style={s.warning}>
              <Icon.AlertTriangle size={15} style={s.warnIcon} />
              <span>{t("import.warning")}</span>
            </div>
            <div style={s.pickRow}>
              <input
                ref={inputRef}
                type="file"
                accept={IMPORT_ACCEPT}
                aria-label={t("import.fileLabel")}
                style={s.hiddenInput}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = ""; // allow re-picking the same file after an error
                  if (file) void pick(file);
                }}
              />
              <Button kind="secondary" icon="Upload" onClick={() => inputRef.current?.click()} loading={reading}>
                {reading ? t("import.reading") : t("import.choose")}
              </Button>
              <span style={s.muted}>{t("import.maxSize")}</span>
            </div>
            {error && (
              <div role="alert" style={s.error}>
                {error}
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
