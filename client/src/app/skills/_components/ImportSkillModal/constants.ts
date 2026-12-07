/** File types the import accepts (D4): a markdown skill or a zip with SKILL.md. */
export const IMPORT_ACCEPT = ".md,.markdown,.zip";

/** Client-side size cap (I1); the server enforces the same 1 MB after base64 decoding. */
export const MAX_IMPORT_BYTES = 1024 * 1024;

/** SkillCreate.version_message max length. */
export const VERSION_MESSAGE_MAX = 200;
