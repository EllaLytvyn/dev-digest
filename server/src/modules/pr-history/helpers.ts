import type { PrHistory } from '@devdigest/shared';
import type { TouchingPr } from '../../adapters/github/pr-history.js';

interface FileStat {
  path: string;
  additions: number;
  deletions: number;
}

/**
 * The `max` files to look up history for. Files with deletions certainly exist on the base
 * branch, so they go first; purely added files usually have no history there and would crowd
 * out real matches. Then the biggest change (additions + deletions), ties by path.
 */
export function pickPaths(files: FileStat[], max: number): string[] {
  return [...files]
    .sort(
      (a, b) =>
        Number(b.deletions > 0) - Number(a.deletions > 0) ||
        b.additions + b.deletions - (a.additions + a.deletions) ||
        a.path.localeCompare(b.path),
    )
    .slice(0, max)
    .map((f) => f.path);
}

/** Group (file, PR) rows by PR number: newest merge first, PR itself excluded. */
export function toPrHistory(
  rows: TouchingPr[],
  opts: { excludeNumber: number; limit: number },
): PrHistory {
  const byNumber = new Map<number, PrHistory['history'][number]>();
  for (const r of rows) {
    if (r.number === opts.excludeNumber) continue;
    const item = byNumber.get(r.number);
    if (!item) {
      byNumber.set(r.number, {
        pr_number: r.number,
        title: r.title,
        merged_at: r.mergedAt,
        author: r.author,
        files_overlap: [r.path],
        notes: '',
      });
    } else if (!item.files_overlap.includes(r.path)) {
      item.files_overlap.push(r.path);
    }
  }
  const history = [...byNumber.values()]
    .sort((a, b) => Date.parse(b.merged_at) - Date.parse(a.merged_at) || b.pr_number - a.pr_number)
    .slice(0, opts.limit);
  return { history };
}
