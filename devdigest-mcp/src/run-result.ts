import { Severity, type RunSummary } from '@devdigest/shared';
import { z } from 'zod';
import type { DevDigestApi } from './api.js';
import { ToolError } from './errors.js';
import { clip, compactFinding, sortFindings } from './format.js';

/**
 * A required-but-nullable output field, listed as `anyOf: [{type}, {type: "null"}]`. Without the
 * description on the inner type Zod folds it into `type: [..., "null"]`, which some MCP clients reject.
 */
export const orNull = <T extends z.ZodType>(type: T, description: string) =>
  z.union([type.describe(description), z.null()]);

/** Keeps the answer inside the client's output budget; the worst findings come first. */
export const MAX_FINDINGS = 30;
const MAX_SUMMARY = 600;
const MAX_RUN_ERROR = 300;

export const FindingSchema = z.object({
  // `Severity` is a Zod 3 enum from shared; only its plain `options` array crosses into Zod 4.
  severity: z.enum(Severity.options),
  category: z.string(),
  title: z.string(),
  file: z.string(),
  line: z.number(),
  rationale: z.string(),
  suggestion: z.string().optional(),
});

/** Response of get_findings; run_agent_on_pr extends it with `joined_existing_run`. */
export const RunResultSchema = z.object({
  status: z.enum(['done', 'running']),
  repo: z.string(),
  pr: z.number(),
  run_id: z.string(),
  agent: orNull(z.string(), 'Agent name; null when the agent was deleted.'),
  verdict: orNull(z.string(), 'Review verdict; null when none was saved.').optional(),
  score: orNull(z.number(), 'Review score; null when none was saved.').optional(),
  summary: z.string().optional(),
  counts: z.object({ critical: z.number(), warning: z.number(), suggestion: z.number() }),
  total: z.number(),
  returned: z.number(),
  hidden_dismissed: z.number(),
  findings: z.array(FindingSchema),
  hint: z.string().optional(),
});
export type RunResult = z.infer<typeof RunResultSchema>;

export const RunAgentResultSchema = RunResultSchema.extend({ joined_existing_run: z.boolean() });
export type RunAgentResult = z.infer<typeof RunAgentResultSchema>;

export interface RunRef {
  /** `full_name`, as shown to the model. */
  repo: string;
  pr: number;
  prId: string;
}

const q = (s: string): string => JSON.stringify(s);

/** The get_findings call that reads the latest run of this agent. */
export function readCall(ref: RunRef, agent: string | null): string {
  return `get_findings with pr ${ref.pr}, repo ${q(ref.repo)}${agent ? `, agent ${q(agent)}` : ''}`;
}

/** What to do about a run: the `done` result, a `running` result, or a ToolError. */
export async function loadRunResult(
  api: Pick<DevDigestApi, 'listReviews'>,
  ref: RunRef,
  run: RunSummary,
): Promise<RunResult> {
  const base = { repo: ref.repo, pr: ref.pr, run_id: run.run_id, agent: run.agent_name ?? null };
  const noCounts = { critical: 0, warning: 0, suggestion: 0 };

  if (run.status === 'failed') {
    const reason = (run.error?.trim() || 'No error text was saved.').replace(/\.+$/, '');
    throw new ToolError(
      `Run ${run.run_id} failed: ${clip(reason, MAX_RUN_ERROR)}. Fix the cause (often a provider key in Settings), then call run_agent_on_pr again.`,
    );
  }
  if (run.status === 'cancelled') {
    throw new ToolError(`Run ${run.run_id} was cancelled. Call run_agent_on_pr to start a new one.`);
  }
  if (run.status !== 'done') {
    return {
      ...base,
      status: 'running',
      counts: noCounts,
      total: 0,
      returned: 0,
      hidden_dismissed: 0,
      findings: [],
      hint: `Run ${run.run_id} is still running. When it is done, call ${readCall(ref, base.agent)}.`,
    };
  }

  const reviews = await api.listReviews(ref.prId);
  const review = reviews.find((r) => r.run_id === run.run_id && r.kind === 'review');
  if (!review) {
    return {
      ...base,
      status: 'done',
      counts: noCounts,
      total: 0,
      returned: 0,
      hidden_dismissed: 0,
      findings: [],
      hint: `The review of run ${run.run_id} is no longer stored (it may have been deleted in the web app). Call run_agent_on_pr to start a new one.`,
    };
  }

  const live = review.findings.filter((f) => !f.dismissed_at);
  const counts = {
    critical: live.filter((f) => f.severity === 'CRITICAL').length,
    warning: live.filter((f) => f.severity === 'WARNING').length,
    suggestion: live.filter((f) => f.severity === 'SUGGESTION').length,
  };
  const findings = sortFindings(live).slice(0, MAX_FINDINGS).map(compactFinding);
  const hint =
    findings.length < live.length
      ? `Showing the ${findings.length} most severe of ${live.length} findings. The rest are on the PR page in DevDigest.`
      : undefined;

  return {
    ...base,
    status: 'done',
    verdict: review.verdict,
    score: review.score,
    ...(review.summary ? { summary: clip(review.summary, MAX_SUMMARY) } : {}),
    counts,
    total: live.length,
    returned: findings.length,
    hidden_dismissed: review.findings.length - live.length,
    findings,
    ...(hint ? { hint } : {}),
  };
}
