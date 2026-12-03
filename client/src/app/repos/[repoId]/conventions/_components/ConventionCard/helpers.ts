import type { ConventionCandidate, ConventionDecision } from "@devdigest/shared";
import { lineLabel } from "@/lib/findings";
import { githubBlobUrl } from "@/lib/github-urls";
import { CONFIDENCE_OK_PCT, CONFIDENCE_WARN_PCT } from "./constants";

export function confidenceColor(pct: number): string {
  if (pct >= CONFIDENCE_OK_PCT) return "var(--ok)";
  if (pct >= CONFIDENCE_WARN_PCT) return "var(--warn)";
  return "var(--text-muted)";
}

/** `path:25`, `path:33-36`, or just the path when the lines are unknown. */
export function evidenceLabel(c: ConventionCandidate): string {
  const start = c.evidence_start_line;
  if (start == null) return c.evidence_path;
  return `${c.evidence_path}:${lineLabel({ start_line: start, end_line: c.evidence_end_line ?? start })}`;
}

/** The evidence on GitHub, at the scanned commit so the lines still match. */
export function evidenceUrl(c: ConventionCandidate, repoFullName: string, fallbackRef: string): string {
  return githubBlobUrl(
    repoFullName,
    c.evidence_sha ?? fallbackRef,
    c.evidence_path,
    c.evidence_start_line ?? undefined,
    c.evidence_end_line ?? undefined,
  );
}

/** A second click on the active button takes the decision back. */
export function nextDecision(c: ConventionCandidate, clicked: "accepted" | "rejected"): ConventionDecision {
  const active = clicked === "accepted" ? c.accepted : !!c.rejected;
  return active ? "pending" : clicked;
}

/** A click that ends a text selection must not open the editor. */
export function isSelectingText(): boolean {
  return (window.getSelection()?.toString() ?? "") !== "";
}
