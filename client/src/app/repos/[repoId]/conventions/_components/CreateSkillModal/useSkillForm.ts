import React from "react";
import type { ConventionCandidate, SkillType } from "@devdigest/shared";
import { useConventionsDraft } from "@/lib/hooks/conventions";
import { useSkills } from "@/lib/hooks/skills";
import { freeName, isSlug, retitle } from "./helpers";

export interface SkillFields {
  name: string;
  description: string;
  type: SkillType;
  enabled: boolean;
  body: string;
}

/**
 * Form state: the server's draft for the ticked conventions, overlaid with the
 * user's edits — so ticking another convention rebuilds only what wasn't edited.
 */
export function useSkillForm(repoId: string, accepted: ConventionCandidate[]) {
  const [excluded, setExcluded] = React.useState<readonly string[]>([]);
  const [edits, setEdits] = React.useState<Partial<SkillFields>>({});
  const ids = accepted.map((c) => c.id).filter((id) => !excluded.includes(id));
  const draft = useConventionsDraft(repoId, ids);
  const { data: skills } = useSkills();

  const baseName = draft.data?.name ?? "";
  const takenNames = skills?.map((s) => s.name) ?? [];
  const name = edits.name ?? (baseName && freeName(baseName, takenNames));
  const fields: SkillFields = {
    name,
    description: edits.description ?? draft.data?.description ?? "",
    type: edits.type ?? "convention",
    enabled: edits.enabled ?? false,
    body: edits.body ?? retitle(draft.data?.body ?? "", baseName, name),
  };

  const set = <K extends keyof SkillFields>(key: K, value: SkillFields[K]) =>
    setEdits((prev) => ({ ...prev, [key]: value }));
  const setName = (next: string) =>
    setEdits((prev) => ({
      ...prev,
      name: next,
      ...(prev.body !== undefined ? { body: retitle(prev.body, name, next) } : {}),
    }));
  const toggle = (id: string, included: boolean) => {
    setExcluded((prev) => (included ? prev.filter((x) => x !== id) : [...prev, id]));
    setEdits(({ body: _body, description: _description, ...rest }) => rest);
  };

  return {
    fields,
    ids,
    evidenceFiles: draft.data?.evidence_files ?? [],
    set,
    setName,
    toggle,
    /** The text on screen belongs to the ticked conventions. */
    ready: ids.length > 0 && draft.isSuccess && !draft.isPlaceholderData,
    draftError: draft.error,
    textEdited: edits.body !== undefined || edits.description !== undefined,
    dirty: Object.keys(edits).length > 0 || excluded.length > 0,
    nameValid: isSlug(fields.name),
    nameTaken: takenNames.includes(fields.name),
    valid: isSlug(fields.name) && fields.description.trim() !== "" && fields.body.trim() !== "",
  };
}
