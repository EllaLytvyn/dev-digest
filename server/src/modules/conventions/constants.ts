/** Constants for the conventions module (M2 homework). Pure — no adapter / db imports. */

export const CONVENTIONS_FEATURE = 'conventions' as const;
export const EXTRACTION_SCHEMA_NAME = 'ConventionExtraction';
export const SYSTEM_PROMPT_TEMPLATE = 'conventions.system.md';

/** How many ranked source files code picks via repoIntel.getConventionSamples(). */
export const SAMPLE_FILES = 12;
/** Characters of each file that reach the model (cut at a line end). */
export const MAX_SAMPLE_CHARS = 6_000;
export const MAX_CONFIG_CHARS = 3_000;

/** Config search: root plus nested packages (client/, packages/x/). */
export const CONFIG_SEARCH = { maxDepth: 3, limit: 8 } as const;

/** Candidates kept per scan, best confidence first. */
export const MAX_CANDIDATES = 20;
export const MAX_RULE_CHARS = 300;
export const MAX_CATEGORY_CHARS = 40;
export const DEFAULT_CATEGORY = 'general';

/** Fewer visible characters than this prove nothing (`}`, `});`). */
export const MIN_SNIPPET_CHARS = 8;
/** Longer evidence is cut to its first lines. */
export const MAX_SNIPPET_LINES = 12;

/** Share of common words above which two rules count as the same one. */
export const SAME_RULE_SIMILARITY = 0.6;

/** One call per scan: no reprompt on a broken answer. */
export const EXTRACTION_MAX_RETRIES = 0;

export const DRAFT_SKILL_NAME = 'repo-conventions';
