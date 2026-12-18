import { and, desc, eq, inArray, isNotNull, sql } from 'drizzle-orm';
import type { PrDetail, PrMeta } from '@devdigest/shared';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import type { PullRow } from '../../db/rows.js';

export type { PullRow };
export type RepoRow = typeof t.repos.$inferSelect;
export type PrFileRow = typeof t.prFiles.$inferSelect;
export type PrCommitRow = typeof t.prCommits.$inferSelect;

/**
 * F1 — pulls data-access: pull_requests, pr_files, pr_commits, plus the two
 * read-side aggregates the PR list shows (latest review score, run cost).
 * Workspace-scoped where the table carries workspace_id.
 */
export class PullsRepository {
  constructor(private db: Db) {}

  async getRepo(workspaceId: string, repoId: string): Promise<RepoRow | undefined> {
    const [repo] = await this.db
      .select()
      .from(t.repos)
      .where(and(eq(t.repos.workspaceId, workspaceId), eq(t.repos.id, repoId)));
    return repo;
  }

  async getRepoById(repoId: string): Promise<RepoRow | undefined> {
    const [repo] = await this.db.select().from(t.repos).where(eq(t.repos.id, repoId));
    return repo;
  }

  async getPull(workspaceId: string, prId: string): Promise<PullRow | undefined> {
    const [pr] = await this.db
      .select()
      .from(t.pullRequests)
      .where(and(eq(t.pullRequests.workspaceId, workspaceId), eq(t.pullRequests.id, prId)));
    return pr;
  }

  async getPullByNumber(workspaceId: string, repoId: string, number: number): Promise<PullRow | undefined> {
    const [pr] = await this.db
      .select()
      .from(t.pullRequests)
      .where(
        and(
          eq(t.pullRequests.workspaceId, workspaceId),
          eq(t.pullRequests.repoId, repoId),
          eq(t.pullRequests.number, number),
        ),
      );
    return pr;
  }

  async listByRepo(repoId: string): Promise<PullRow[]> {
    return this.db.select().from(t.pullRequests).where(eq(t.pullRequests.repoId, repoId));
  }

  /**
   * Idempotent import of one PR from GitHub's list payload (unique repo_id+number).
   * On conflict only the fields GitHub changes over a PR's life are refreshed;
   * diff stats are owned by the detail fetch / backfill.
   */
  async upsertFromList(workspaceId: string, repoId: string, pr: PrMeta): Promise<void> {
    const updatedAt = pr.updated_at ? new Date(pr.updated_at) : null;
    await this.db
      .insert(t.pullRequests)
      .values({
        workspaceId,
        repoId,
        number: pr.number,
        title: pr.title,
        author: pr.author,
        branch: pr.branch,
        base: pr.base,
        headSha: pr.head_sha,
        additions: pr.additions,
        deletions: pr.deletions,
        filesCount: pr.files_count,
        status: pr.status,
        openedAt: pr.opened_at ? new Date(pr.opened_at) : null,
        updatedAt,
      })
      .onConflictDoUpdate({
        target: [t.pullRequests.repoId, t.pullRequests.number],
        set: { title: pr.title, headSha: pr.head_sha, status: pr.status, updatedAt },
      });
  }

  async updateDiffStats(
    prId: string,
    stats: { additions: number; deletions: number; filesCount: number },
  ): Promise<void> {
    await this.db.update(t.pullRequests).set(stats).where(eq(t.pullRequests.id, prId));
  }

  async touchPolled(repoId: string): Promise<void> {
    await this.db.update(t.repos).set({ lastPolledAt: new Date() }).where(eq(t.repos.id, repoId));
  }

  /** Latest kind='review' score per PR (newest first → first seen wins). */
  async latestReviewScores(prIds: string[]): Promise<Map<string, number | null>> {
    const byPr = new Map<string, number | null>();
    if (prIds.length === 0) return byPr;
    const rows = await this.db
      .select({ prId: t.reviews.prId, score: t.reviews.score })
      .from(t.reviews)
      .where(and(inArray(t.reviews.prId, prIds), eq(t.reviews.kind, 'review')))
      .orderBy(desc(t.reviews.createdAt));
    for (const r of rows) if (!byPr.has(r.prId)) byPr.set(r.prId, r.score);
    return byPr;
  }

  /**
   * Total spend per PR over settled ('done') runs that carry a real cost.
   * Failed/cancelled and pre-M1 rows (NULL) are excluded, so a PR without priced
   * runs is absent from the map ("—" in the UI), never a fake $0.00.
   */
  async settledCostByPr(workspaceId: string, prIds: string[]): Promise<Map<string, number>> {
    const byPr = new Map<string, number>();
    if (prIds.length === 0) return byPr;
    const rows = await this.db
      .select({
        prId: t.agentRuns.prId,
        cost: sql<number>`sum(${t.agentRuns.costUsd})`.mapWith(Number),
      })
      .from(t.agentRuns)
      .where(
        and(
          eq(t.agentRuns.workspaceId, workspaceId),
          inArray(t.agentRuns.prId, prIds),
          eq(t.agentRuns.status, 'done'),
          isNotNull(t.agentRuns.costUsd),
        ),
      )
      .groupBy(t.agentRuns.prId);
    for (const r of rows) if (r.prId) byPr.set(r.prId, r.cost);
    return byPr;
  }

  async listFiles(prId: string): Promise<PrFileRow[]> {
    return this.db.select().from(t.prFiles).where(eq(t.prFiles.prId, prId));
  }

  async listCommits(prId: string): Promise<PrCommitRow[]> {
    return this.db.select().from(t.prCommits).where(eq(t.prCommits.prId, prId));
  }

  /**
   * Persist a fresh GitHub detail fetch: files, commits, body and diff stats in
   * ONE transaction, so a failure mid-way never leaves a PR with its files wiped.
   */
  async replaceDetail(prId: string, detail: PrDetail): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.delete(t.prFiles).where(eq(t.prFiles.prId, prId));
      if (detail.files.length > 0) {
        await tx.insert(t.prFiles).values(
          detail.files.map((f) => ({
            prId,
            path: f.path,
            additions: f.additions,
            deletions: f.deletions,
            patch: f.patch ?? null,
          })),
        );
      }
      await tx.delete(t.prCommits).where(eq(t.prCommits.prId, prId));
      if (detail.commits.length > 0) {
        await tx.insert(t.prCommits).values(
          detail.commits.map((c) => ({
            prId,
            sha: c.sha,
            message: c.message,
            author: c.author,
            committedAt: c.committed_at ? new Date(c.committed_at) : null,
          })),
        );
      }
      await tx
        .update(t.pullRequests)
        .set({
          body: detail.body ?? null,
          // Diff stats aren't on GitHub's PR-list payload — backfill them from
          // the detail fetch so the Pull Requests list shows real size/files.
          additions: detail.additions,
          deletions: detail.deletions,
          filesCount: detail.files_count,
        })
        .where(eq(t.pullRequests.id, prId));
    });
  }
}
