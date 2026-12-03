/** Constants for the skills module (M2). Pure — no adapter / db imports. */

/** Version recorded for a newly-created skill. */
export const INITIAL_SKILL_VERSION = 1;

/** Snapshot message of v1 when the client sends none, by source. */
export const INITIAL_VERSION_MESSAGE = {
  manual: 'Initial version',
  imported_file: 'Imported',
  extracted: 'Extracted from conventions',
} as const;

/** Stats window: last N days of `agent_runs.ran_at`, status 'done' only. */
export const STATS_WINDOW_DAYS = 30;
export const DONE_RUN_STATUS = 'done';

/** Decoded upload cap for POST /skills/import/preview (1 MB). */
export const MAX_UPLOAD_BYTES = 1_048_576;
/** Longest base64 string that can decode to ≤ MAX_UPLOAD_BYTES (checked before decoding). */
export const MAX_UPLOAD_BASE64_CHARS = Math.ceil(MAX_UPLOAD_BYTES / 3) * 4;
/** Route bodyLimit: the base64 payload plus room for the JSON envelope and filename. */
export const IMPORT_BODY_LIMIT = MAX_UPLOAD_BASE64_CHARS + 16 * 1024;

/** Zip limits, checked against the central directory before anything is inflated. */
export const ARCHIVE_LIMITS = {
  maxEntries: 500,
  /** The core (SKILL.md) entry. */
  maxEntryBytes: 256 * 1024,
  /** Sum of the entries actually inflated. */
  maxTotalBytes: 1_048_576,
} as const;

/** Upload extensions (lower-case). */
export const MARKDOWN_EXTENSIONS = ['.md', '.markdown'] as const;
export const ZIP_EXTENSIONS = ['.zip'] as const;

/** The preferred core file name inside an archive (compared case-insensitively). */
export const SKILL_CORE_FILE = 'skill.md';

/** Limits mirrored from the SkillInput contract, used only to warn in the preview. */
export const SKILL_NAME_MAX = 100;
export const SKILL_DESCRIPTION_MAX = 1000;
export const SKILL_BODY_MAX = 50_000;
