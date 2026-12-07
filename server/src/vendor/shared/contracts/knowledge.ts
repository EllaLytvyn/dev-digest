import { z } from 'zod';
import { FindingCategory } from './findings.js';

/**
 * Conformance, Onboarding, Eval, Memory, Conventions, Skills,
 * Agents and their DTOs.
 */

// ---- Conformance ----
export const ConformanceStatus = z.enum(['implemented', 'missing', 'out_of_scope']);
export type ConformanceStatus = z.infer<typeof ConformanceStatus>;

export const ConformanceItem = z.object({
  requirement: z.string(),
  status: ConformanceStatus,
  evidence_file: z.string().nullish(),
  notes: z.string().nullish(),
});
export type ConformanceItem = z.infer<typeof ConformanceItem>;

export const Conformance = z.object({
  spec_id: z.string(),
  spec_title: z.string(),
  items: z.array(ConformanceItem),
  completeness_pct: z.number().min(0).max(100),
});
export type Conformance = z.infer<typeof Conformance>;

// ---- Onboarding ----
export const OnboardingLink = z.object({
  label: z.string(),
  path: z.string(),
});
export type OnboardingLink = z.infer<typeof OnboardingLink>;

export const OnboardingSection = z.object({
  kind: z.string(),
  title: z.string(),
  body: z.string(), // markdown
  diagram: z.string().nullish(), // mermaid
  links: z.array(OnboardingLink),
});
export type OnboardingSection = z.infer<typeof OnboardingSection>;

export const Onboarding = z.object({
  sections: z.array(OnboardingSection),
});
export type Onboarding = z.infer<typeof Onboarding>;

// ---- Eval ----
export const EvalPerTrace = z.object({
  name: z.string(),
  pass: z.boolean(),
  expected: z.unknown(),
  actual: z.unknown(),
});
export type EvalPerTrace = z.infer<typeof EvalPerTrace>;

export const EvalRun = z.object({
  recall: z.number().min(0).max(1),
  precision: z.number().min(0).max(1),
  citation_accuracy: z.number().min(0).max(1),
  traces_passed: z.number().int(),
  traces_total: z.number().int(),
  duration_ms: z.number().int(),
  cost_usd: z.number().nullable(),
  per_trace: z.array(EvalPerTrace),
});
export type EvalRun = z.infer<typeof EvalRun>;

export const EvalOwnerKind = z.enum(['skill', 'agent']);
export type EvalOwnerKind = z.infer<typeof EvalOwnerKind>;

export const EvalCase = z.object({
  id: z.string(),
  owner_kind: EvalOwnerKind,
  owner_id: z.string(),
  name: z.string(),
  input_diff: z.string(),
  input_files: z.unknown(),
  input_meta: z.unknown(),
  expected_output: z.unknown(),
  notes: z.string().nullish(),
});
export type EvalCase = z.infer<typeof EvalCase>;

// ---- Memory ----
export const MemoryScope = z.enum(['repo', 'global', 'team']);
export type MemoryScope = z.infer<typeof MemoryScope>;

export const MemoryKind = z.enum([
  'decision',
  'convention',
  'preference',
  'fact',
  'learning',
]);
export type MemoryKind = z.infer<typeof MemoryKind>;

export const MemorySource = z.object({
  pr: z.number().int().nullish(),
  context: z.string(),
});
export type MemorySource = z.infer<typeof MemorySource>;

export const MemoryItem = z.object({
  content: z.string(),
  scope: MemoryScope,
  kind: MemoryKind,
  confidence: z.number().min(0).max(1),
  sources: z.array(MemorySource),
});
export type MemoryItem = z.infer<typeof MemoryItem>;

// ---- Skills ----
export const SkillType = z.enum(['rubric', 'convention', 'security', 'custom']);
export type SkillType = z.infer<typeof SkillType>;

// 'imported_file' = uploaded .md / .zip via the import preview (M2). Imported
// skills are stored DISABLED until a human vets and enables them.
export const SkillSource = z.enum(['manual', 'imported_url', 'imported_file', 'extracted', 'community']);
export type SkillSource = z.infer<typeof SkillSource>;

export const Skill = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  type: SkillType,
  source: SkillSource,
  body: z.string(),
  enabled: z.boolean(),
  version: z.number().int(),
  evidence_files: z.array(z.string()).nullish(),
  // ---- computed on read, never stored (M2) ----
  /** Agents linking this skill now (agent_skills). */
  agent_count: z.number().int().optional(),
  /** Share of the last 30 days' runs that had the skill linked AND injected; null = no runs. */
  pull_rate: z.number().min(0).max(1).nullish(),
  /** accepted / (accepted + dismissed) findings of runs that injected the skill; null = none decided. */
  accept_rate: z.number().min(0).max(1).nullish(),
  /** Tokens of the saved body (server tokenizer, cl100k_base). */
  body_tokens: z.number().int().optional(),
});
export type Skill = z.infer<typeof Skill>;

/** Create form / confirmed import — the editable skill fields. */
export const SkillInput = z.object({
  name: z.string().trim().min(1).max(100),
  /** Directive, required: it is the skill's interface. */
  description: z.string().trim().min(1).max(1000),
  type: SkillType,
  body: z.string().trim().min(1).max(50_000),
});
export type SkillInput = z.infer<typeof SkillInput>;

/** POST /skills body. Imported skills are forced to enabled=false server-side. */
export const SkillCreate = SkillInput.extend({
  source: z.enum(['manual', 'imported_file', 'extracted']).optional(),
  /** Honoured only for source 'extracted' (default false); other sources keep their own rule. */
  enabled: z.boolean().optional(),
  /** Repo-relative evidence paths, stored only for source 'extracted'. */
  evidence_files: z.array(z.string().min(1).max(500)).max(100).optional(),
  /** Message of the v1 snapshot; server defaults it when absent. */
  version_message: z.string().trim().max(200).optional(),
});
export type SkillCreate = z.infer<typeof SkillCreate>;

/** PUT /skills/:id body. A content change bumps the version; `enabled` alone does not. */
export const SkillUpdate = SkillInput.partial().extend({
  enabled: z.boolean().optional(),
  /** "What changed?" — stored on the new version's snapshot. */
  version_message: z.string().trim().max(200).optional(),
});
export type SkillUpdate = z.infer<typeof SkillUpdate>;

/** One body snapshot from skill_versions (GET /skills/:id/versions, newest first). */
export const SkillVersion = z.object({
  version: z.number().int(),
  body: z.string(),
  message: z.string().nullable(),
  created_at: z.string(),
});
export type SkillVersion = z.infer<typeof SkillVersion>;

/** POST /skills/:id/restore body — creates a NEW version with that version's body. */
export const SkillRestore = z.object({ version: z.number().int().positive() });
export type SkillRestore = z.infer<typeof SkillRestore>;

/**
 * GET /skills/:id/stats. Window = last `window_days` days of DONE runs.
 * Correlation, not attribution: "findings" are findings of runs whose prompt
 * contained the skill (agent_run_skills.injected).
 */
export const SkillStats = z.object({
  window_days: z.number().int(),
  agents: z.array(z.object({ id: z.string(), name: z.string() })),
  pull_rate: z.number().min(0).max(1).nullable(),
  accept_rate: z.number().min(0).max(1).nullable(),
  findings: z.number().int(),
  /** Finding COUNTS per category (not money). */
  findings_by_category: z.record(FindingCategory, z.number().int()),
});
export type SkillStats = z.infer<typeof SkillStats>;

/** POST /skills/import/preview — an uploaded .md or .zip, base64-encoded. */
export const SkillImportRequest = z.object({
  filename: z.string().min(1).max(255),
  content_base64: z.string().min(1),
});
export type SkillImportRequest = z.infer<typeof SkillImportRequest>;

/**
 * What the import extracted — NOT saved. The user confirms (optionally editing
 * name/description/type) and the client POSTs /skills with source 'imported_file'.
 * Other archive entries are only listed, never read or executed.
 */
export const SkillImportPreview = z.object({
  name: z.string(),
  description: z.string(),
  type: SkillType,
  body: z.string(),
  /** Path the core came from: 'SKILL.md', 'my-skill/SKILL.md', or the .md itself. */
  core_file: z.string(),
  ignored_files: z.array(z.string()),
  warnings: z.array(z.string()),
});
export type SkillImportPreview = z.infer<typeof SkillImportPreview>;

export const CommunitySkill = z.object({
  name: z.string(),
  repo: z.string(),
  stars: z.number().int(),
  lang: z.string(),
  desc: z.string(),
});
export type CommunitySkill = z.infer<typeof CommunitySkill>;

// ---- Conventions ----
export const ConventionCandidate = z.object({
  id: z.string(),
  rule: z.string(),
  evidence_path: z.string(),
  evidence_snippet: z.string(),
  confidence: z.number().min(0).max(1),
  accepted: z.boolean(),
  /** Never true together with `accepted`; both false = not decided yet. */
  rejected: z.boolean().optional(),
  category: z.string().nullish(),
  /** 1-based lines of the snippet in `evidence_path`, located by code at scan time. */
  evidence_start_line: z.number().int().positive().nullish(),
  evidence_end_line: z.number().int().positive().nullish(),
  /** Commit those lines refer to; null when the clone had no readable HEAD. */
  evidence_sha: z.string().nullish(),
});
export type ConventionCandidate = z.infer<typeof ConventionCandidate>;

/** The last finished scan of a repo. */
export const ConventionScan = z.object({
  scanned_at: z.string(),
  /** Source files sampled by code (config files are not counted). */
  sample_files: z.number().int(),
});
export type ConventionScan = z.infer<typeof ConventionScan>;

/** GET /repos/:id/conventions. `scan: null` = extraction was never run. */
export const ConventionsView = z.object({
  candidates: z.array(ConventionCandidate),
  scan: ConventionScan.nullable(),
});
export type ConventionsView = z.infer<typeof ConventionsView>;

/** POST /repos/:id/conventions/extract. */
export const ConventionsExtractResult = ConventionsView.extend({
  /** Candidates code dropped because their evidence is not in the sampled files. */
  dropped: z.number().int(),
});
export type ConventionsExtractResult = z.infer<typeof ConventionsExtractResult>;

export const ConventionDecision = z.enum(['accepted', 'rejected', 'pending']);
export type ConventionDecision = z.infer<typeof ConventionDecision>;

/** PATCH /conventions/:id body. */
export const ConventionPatch = z.object({
  decision: ConventionDecision.optional(),
  rule: z.string().trim().min(1).max(500).optional(),
  /** Another fragment of the SAME file; the server refuses one that is not in it. */
  evidence_snippet: z.string().min(1).max(5000).optional(),
});
export type ConventionPatch = z.infer<typeof ConventionPatch>;

/** POST /repos/:id/conventions/skill-draft body. No ids = every accepted candidate. */
export const ConventionSkillDraftRequest = z.object({
  ids: z.array(z.string().uuid()).min(1).max(200).optional(),
});
export type ConventionSkillDraftRequest = z.infer<typeof ConventionSkillDraftRequest>;

/** Merged from ACCEPTED candidates only. Saves nothing — the client POSTs /skills. */
export const ConventionSkillDraft = z.object({
  name: z.string(),
  description: z.string(),
  body: z.string(),
  evidence_files: z.array(z.string()),
  /** Accepted candidates the body was built from. */
  ids: z.array(z.string()),
});
export type ConventionSkillDraft = z.infer<typeof ConventionSkillDraft>;

// ---- Agents ----
// 'openrouter' routes through the OpenAI-compatible API (OpenAIProvider with a
// custom baseURL) — used by the CI runner for cheap models (DeepSeek/GLM/MiniMax).
export const Provider = z.enum(['openai', 'anthropic', 'openrouter']);
export type Provider = z.infer<typeof Provider>;

// Review execution strategy (matches @devdigest/reviewer-core's ReviewStrategy):
//  - single-pass: send the WHOLE diff in ONE model call (default)
//  - map-reduce:  one model call PER changed file (for very large diffs)
//  - auto:        single-pass, switching to map-reduce when the diff is large
export const ReviewStrategy = z.enum(['single-pass', 'map-reduce', 'auto']);
export type ReviewStrategy = z.infer<typeof ReviewStrategy>;

// CI gate policy — when a review should BLOCK (REQUEST_CHANGES + fail the check)
// vs just comment. Deterministic from finding severities, NOT the model's verdict:
//  - never:    never block, always comment (advisory only)
//  - critical: block iff >=1 CRITICAL finding (default)
//  - warning:  block iff >=1 WARNING or CRITICAL finding
//  - any:      block iff >=1 finding of any severity
export const CiFailOn = z.enum(['never', 'critical', 'warning', 'any']);
export type CiFailOn = z.infer<typeof CiFailOn>;

export const Agent = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  provider: Provider,
  model: z.string(),
  system_prompt: z.string(),
  output_schema: z.unknown().nullish(),
  enabled: z.boolean(),
  version: z.number().int(),
  strategy: ReviewStrategy.default('single-pass'),
  ci_fail_on: CiFailOn.default('critical'),
  // Inject repo-intel context (repo skeleton + callers + rank note) into this
  // agent's review prompt. Default on; gated again by the global flag.
  repo_intel: z.boolean().default(true),
  /** Skills linked to the agent — counted from agent_skills, never stored (M2). */
  skill_count: z.number().int().optional(),
  // ---- computed on read over the agent's finished runs, never stored ----
  run_count: z.number().int().optional(),
  /** accepted / (accepted + dismissed) findings; null = none decided yet. */
  accept_rate: z.number().min(0).max(1).nullish(),
  /** Average USD per run with a known cost; null = no such run. */
  avg_cost_usd: z.number().nullish(),
});
export type Agent = z.infer<typeof Agent>;

export const AgentSkillLink = z.object({
  agent_id: z.string(),
  skill_id: z.string(),
  order: z.number().int(),
});
export type AgentSkillLink = z.infer<typeof AgentSkillLink>;

// The immutable config snapshot captured in `agent_versions` whenever an agent's
// config changes (everything but `enabled`). Mirrors the shape written by the
// agents repository — provider/model/prompt/output_schema/strategy/gate/repo_intel
// plus the ordered skill ids linked at snapshot time. Used for reproducibility
// (eval replays a past version) and for surfacing an agent's edit history.
export const AgentVersionConfig = z.object({
  provider: Provider,
  model: z.string(),
  system_prompt: z.string(),
  output_schema: z.unknown().nullish(),
  strategy: ReviewStrategy,
  ci_fail_on: CiFailOn,
  repo_intel: z.boolean(),
  skills: z.array(z.string()),
});
export type AgentVersionConfig = z.infer<typeof AgentVersionConfig>;

export const AgentVersion = z.object({
  agent_id: z.string(),
  version: z.number().int(),
  config: AgentVersionConfig,
  created_at: z.string(),
});
export type AgentVersion = z.infer<typeof AgentVersion>;
