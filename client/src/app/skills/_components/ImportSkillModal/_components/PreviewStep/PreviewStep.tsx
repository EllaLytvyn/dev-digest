/* Step 2 of the import (I2): what the server extracted from the upload — core
   file, warnings, editable name / type / description, the read-only body and
   the files that were ignored (listed by name only, never read or executed). */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { FormField, Icon, Markdown, SelectInput, TextInput } from "@devdigest/ui";
import type { SkillImportPreview, SkillType } from "@devdigest/shared";
import { SKILL_TYPES } from "@/lib/skills";
import { p } from "./styles";

export interface ImportFields {
  name: string;
  type: SkillType;
  description: string;
}

export function PreviewStep({
  preview,
  fields,
  onFields,
}: {
  preview: SkillImportPreview;
  fields: ImportFields;
  onFields: (next: ImportFields) => void;
}) {
  const t = useTranslations("skills");
  return (
    <div>
      <div style={p.core}>
        {t("import.core")} <span className="mono">{preview.core_file}</span>
      </div>
      {preview.warnings.map((w) => (
        <div key={w} style={p.warning}>
          <Icon.AlertTriangle size={14} style={p.warnIcon} />
          {w}
        </div>
      ))}
      <div style={p.grid}>
        <FormField label={t("import.name")} required>
          <TextInput
            mono
            aria-label={t("import.name")}
            value={fields.name}
            onChange={(name) => onFields({ ...fields, name })}
          />
        </FormField>
        <FormField label={t("import.type")}>
          <SelectInput
            value={fields.type}
            options={SKILL_TYPES}
            onChange={(type) => onFields({ ...fields, type: type as SkillType })}
          />
        </FormField>
      </div>
      <FormField
        label={t("import.description")}
        required
        hint={fields.description.trim() ? undefined : t("import.descriptionMissing")}
      >
        <TextInput
          aria-label={t("import.description")}
          value={fields.description}
          onChange={(description) => onFields({ ...fields, description })}
        />
      </FormField>
      <FormField label={t("import.body")}>
        <div style={p.bodyBox}>
          <Markdown variant="document">{preview.body}</Markdown>
        </div>
      </FormField>
      {preview.ignored_files.length > 0 && (
        <div style={p.ignored}>
          {t("import.ignored")}{" "}
          <span className="mono">{preview.ignored_files.join(", ")}</span>
        </div>
      )}
    </div>
  );
}
