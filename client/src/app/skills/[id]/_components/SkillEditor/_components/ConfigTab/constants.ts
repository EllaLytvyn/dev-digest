import type { SkillFields } from "./helpers";

/** /skills/new starts empty with type `custom` (C9). */
export const EMPTY_FIELDS: SkillFields = { name: "", description: "", type: "custom", body: "" };

/** SkillUpdate.version_message max length ("What changed?"). */
export const VERSION_MESSAGE_MAX = 200;

/** Visible height of the body editor, in lines. */
export const BODY_ROWS = 18;
