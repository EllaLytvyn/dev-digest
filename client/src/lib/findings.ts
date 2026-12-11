/* lib/findings.ts — domain rules for review findings shared by the PR detail
   (FindingsPanel, FindingCard, SeverityFilter) and the PR list / run timeline
   (FindingsSummary). Pure functions + constants, no React. */
import type { FindingRecord, ReviewRecord, Severity } from "@devdigest/shared";

/** Contract severity levels in display order. Type-only on purpose: Next's webpack can't
 *  resolve the `.js` re-exports in @devdigest/shared at runtime, so `Severity.options` is
 *  off-limits; `satisfies` makes tsc flag a level added to / removed from the contract. */
const LEVELS = { CRITICAL: true, WARNING: true, SUGGESTION: true } satisfies Record<Severity, true>;
export const FILTER_SEVERITIES = Object.keys(LEVELS) as Severity[];

/** Sort weight per severity (lower = shown first). */
export const SEVERITY_ORDER: Record<string, number> = {
  CRITICAL: 0,
  WARNING: 1,
  SUGGESTION: 2,
  INFO: 3,
};

/** Confidence below this is hidden when "hide low confidence" is on. */
export const LOW_CONFIDENCE_THRESHOLD = 0.65;

/** Optionally drop low-confidence findings, optionally keep one severity, then sort by severity. */
export function visibleFindings(
  findings: FindingRecord[],
  hideLow: boolean,
  severity: Severity | null = null,
): FindingRecord[] {
  let shown = findings;
  if (hideLow) shown = shown.filter((f) => f.confidence >= LOW_CONFIDENCE_THRESHOLD);
  if (severity) shown = shown.filter((f) => f.severity === severity);
  return [...shown].sort(
    (a, b) => (SEVERITY_ORDER[a.severity] ?? 9) - (SEVERITY_ORDER[b.severity] ?? 9),
  );
}

/** Findings per severity. Always has every contract level (0 when absent); unknown levels are ignored. */
export function countBySeverity(findings: FindingRecord[]): Record<Severity, number> {
  const counts = Object.fromEntries(FILTER_SEVERITIES.map((s) => [s, 0])) as Record<Severity, number>;
  for (const f of findings) {
    if (f.severity in counts) counts[f.severity] += 1;
  }
  return counts;
}

/** Format a finding's line range ("11" when single-line, else "11-15"). */
export function lineLabel(f: Pick<FindingRecord, "start_line" | "end_line">): string {
  return f.start_line === f.end_line ? `${f.start_line}` : `${f.start_line}-${f.end_line}`;
}

/** The newest review of each agent. Input is newest-first (as `/pulls/:id/reviews`
 *  returns it); reviews without an `agent_id` form one bucket of their own. */
export function latestReviews(reviews: ReviewRecord[]): ReviewRecord[] {
  const seen = new Set<string | null>();
  return reviews.filter((r) => {
    if (seen.has(r.agent_id)) return false;
    seen.add(r.agent_id);
    return true;
  });
}

/** Findings of the newest review of each agent. */
export function latestReviewFindings(reviews: ReviewRecord[]): FindingRecord[] {
  return latestReviews(reviews).flatMap((r) => r.findings);
}
