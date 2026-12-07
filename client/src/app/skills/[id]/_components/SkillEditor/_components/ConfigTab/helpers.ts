import type { Skill, SkillType } from "@devdigest/shared";

/** The versioned, editable part of a skill (the Config draft). */
export interface SkillFields {
  name: string;
  description: string;
  type: SkillType;
  body: string;
}

const FIELD_KEYS = ["name", "description", "type", "body"] as const satisfies readonly (keyof SkillFields)[];

export function fieldsOf(skill: Skill): SkillFields {
  return { name: skill.name, description: skill.description, type: skill.type, body: skill.body };
}

/** Only the fields whose draft differs from the saved skill — what Save PUTs (C2). */
export function changedFields(saved: SkillFields, draft: SkillFields): Partial<SkillFields> {
  const patch: Partial<SkillFields> = {};
  for (const k of FIELD_KEYS) {
    if (draft[k] !== saved[k]) Object.assign(patch, { [k]: draft[k] });
  }
  return patch;
}

/** Every required field (all of them are, per SkillInput) has non-blank text. */
export function isComplete(draft: SkillFields): boolean {
  return !!draft.name.trim() && !!draft.description.trim() && !!draft.body.trim();
}

/**
 * Cache value after a PUT: the response may omit read-time fields (agent_count,
 * rates, body_tokens), so keep the cached ones — except body_tokens when the
 * body changed, which would then be stale (the refetch fills it in).
 */
export function mergeSaved(old: Skill | undefined, updated: Skill): Skill {
  const sameBody = old?.body === updated.body;
  return { ...old, ...updated, body_tokens: updated.body_tokens ?? (sameBody ? old?.body_tokens : undefined) };
}
