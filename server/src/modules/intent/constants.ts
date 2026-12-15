/** Constants for the intent module. Pure — no adapter / db imports. */

export const INTENT_FEATURE = 'review_intent' as const;
export const INTENT_SCHEMA_NAME = 'Intent';
/** One reprompt on a malformed answer; the call is cheap. */
export const INTENT_MAX_RETRIES = 1;

/** PR body limits (characters). An embedded plan/spec keeps far more of the body. */
export const MAX_BODY_CHARS = 4_000;
export const MAX_INLINE_PLAN_BODY_CHARS = 16_000;

/** Linked issues: at most N after dedup, body clipped. */
export const MAX_ISSUES = 3;
export const MAX_ISSUE_BODY_CHARS = 3_000;

/** Linked plan/spec files: at most N, each clipped; all references share one budget. */
export const MAX_REF_FILES = 3;
export const MAX_REF_FILE_CHARS = 8_000;
export const MAX_REFS_TOTAL_CHARS = 16_000;

/** External URLs are never fetched; only listed (origin + pathname) in the notes. */
export const MAX_EXTERNAL_URLS = 5;

/** Diff skeleton sent to the classifier: paths and `@@` headers only. */
export const MAX_FILES = 300;
export const MAX_HEADERS_PER_FILE = 8;

/** A referenced file counts as plan/spec only inside one of these directories (any depth). */
export const DOC_DIR_SEGMENTS: readonly string[] = ['docs', 'specs', 'spec', 'plans', 'plan', 'rfcs', 'adr'];
export const DOC_EXTENSIONS: readonly string[] = ['.md', '.mdx', '.txt', '.rst', '.adoc'];

/** Branch-name prefixes that make a ref span two segments in a blob URL (`feat/x`). */
export const BRANCH_PREFIXES: readonly string[] = [
  'feat', 'feature', 'fix', 'bugfix', 'hotfix', 'chore', 'docs', 'refactor', 'release', 'dev', 'test',
];

/** Headings that mark a plan/spec embedded in the PR body (matched at heading level 1–3). */
export const INLINE_PLAN_KEYWORDS: readonly string[] = [
  'implementation plan', 'development plan', 'acceptance criteria', 'specification', 'requirements',
  'plan', 'spec', 'design',
  'критерії приймання', 'специфікація', 'вимоги', 'план',
];
/** This many `- [ ]` / `- [x]` items also count as an embedded plan. */
export const INLINE_PLAN_MIN_CHECKLIST_ITEMS = 3;

/** Deterministic notes the code (not the model) appends to the stored intent. */
export const NOTE_LOW_CONFIDENCE = 'low confidence: empty description; no issue/plan found';
export const NOTE_UNAVAILABLE_PREFIX = 'unavailable: ';
export const NOTE_ISSUE_UNAVAILABLE = 'unavailable';
export const NOTE_PATH_NOT_FOUND = 'not found';
export const NOTE_EXTERNAL_NOT_FETCHED = 'external links not fetched';
