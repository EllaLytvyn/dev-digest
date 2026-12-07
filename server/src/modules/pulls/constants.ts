/** Max PRs whose zeroed diff stats are backfilled per list request (each is a
 *  GitHub detail fetch); the client's periodic refetch handles the remainder. */
export const DIFF_STATS_BACKFILL_LIMIT = 10;
