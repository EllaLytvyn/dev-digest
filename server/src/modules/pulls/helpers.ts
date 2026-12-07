import type { PrDetail, PrMeta } from '@devdigest/shared';
import type { PrCommitRow, PrFileRow, PullRow } from './repository.js';
import { deriveReviewStatus } from './status.js';

/** A persisted PR with all-zero diff stats was imported from the list payload
 *  (which carries none) and still needs a detail fetch to fill them. */
export function needsDiffStats(r: Pick<PullRow, 'additions' | 'deletions' | 'filesCount'>): boolean {
  return r.additions === 0 && r.deletions === 0 && r.filesCount === 0;
}

/** Row → list DTO. `status` is the review status derived from GitHub state + review sha. */
export function toPrMeta(
  r: PullRow,
  extra: { score: number | null; costUsd: number | null; now: number },
): PrMeta {
  return {
    id: r.id,
    number: r.number,
    title: r.title,
    author: r.author,
    branch: r.branch,
    base: r.base,
    head_sha: r.headSha,
    additions: r.additions,
    deletions: r.deletions,
    files_count: r.filesCount,
    status: deriveReviewStatus({
      ghStatus: r.status,
      lastReviewedSha: r.lastReviewedSha,
      headSha: r.headSha,
      updatedAt: r.updatedAt,
      now: extra.now,
    }),
    opened_at: r.openedAt?.toISOString() ?? null,
    updated_at: r.updatedAt?.toISOString() ?? null,
    score: extra.score,
    cost_usd: extra.costUsd,
  };
}

/** Persisted rows → detail DTO (offline fallback when GitHub is unreachable). */
export function toPrDetail(pr: PullRow, files: PrFileRow[], commits: PrCommitRow[]): PrDetail {
  return {
    id: pr.id,
    number: pr.number,
    title: pr.title,
    author: pr.author,
    branch: pr.branch,
    base: pr.base,
    head_sha: pr.headSha,
    additions: pr.additions,
    deletions: pr.deletions,
    files_count: pr.filesCount,
    status: pr.status as PrDetail['status'],
    opened_at: pr.openedAt?.toISOString() ?? null,
    updated_at: pr.updatedAt?.toISOString() ?? null,
    body: pr.body ?? null,
    files: files.map((f) => ({
      path: f.path,
      additions: f.additions,
      deletions: f.deletions,
      patch: f.patch ?? null,
    })),
    commits: commits.map((c) => ({
      sha: c.sha,
      message: c.message,
      author: c.author,
      committed_at: c.committedAt?.toISOString() ?? null,
    })),
  };
}
