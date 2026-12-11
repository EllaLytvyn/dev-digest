import type { SmartDiff } from '@devdigest/shared';
import { classifyFile } from './classify.js';
import { SMART_DIFF_ROLE_ORDER } from './constants.js';

/** Structural slice of a review-with-findings (`ReviewRepository.reviewsForPull`, newest first). */
export interface ReviewWithFindings {
  review: { agentId: string | null };
  findings: { file: string; startLine: number }[];
}

export interface DiffFileInput {
  path: string;
  additions: number;
  deletions: number;
}

export interface FindingLocation {
  file: string;
  startLine: number;
}

/**
 * Findings of the latest review per agent (`null` agent = one group).
 * Input must be newest-first: the first review seen for an agent wins.
 */
export function latestReviewFindings(reviews: readonly ReviewWithFindings[]): FindingLocation[] {
  const seen = new Set<string | null>();
  const out: FindingLocation[] = [];
  for (const r of reviews) {
    if (seen.has(r.review.agentId)) continue;
    seen.add(r.review.agentId);
    for (const f of r.findings) out.push({ file: f.file, startLine: f.startLine });
  }
  return out;
}

/** Groups PR files by role (fixed order, empty groups included); no LLM. */
export function buildSmartDiff(files: readonly DiffFileInput[], findings: readonly FindingLocation[]): SmartDiff {
  const linesByFile = new Map<string, Set<number>>();
  for (const f of findings) {
    const set = linesByFile.get(f.file) ?? new Set<number>();
    set.add(f.startLine);
    linesByFile.set(f.file, set);
  }

  const items = files.map((f) => ({
    role: classifyFile(f.path),
    file: {
      path: f.path,
      additions: f.additions,
      deletions: f.deletions,
      finding_lines: [...(linesByFile.get(f.path) ?? [])].sort((a, b) => a - b),
    },
  }));

  return {
    groups: SMART_DIFF_ROLE_ORDER.map((role) => ({
      role,
      files: items.filter((i) => i.role === role).map((i) => i.file),
    })),
    split_suggestion: {
      too_big: false,
      total_lines: files.reduce((sum, f) => sum + f.additions + f.deletions, 0),
      proposed_splits: [],
    },
  };
}
