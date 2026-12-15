import type {
  GitHubClient,
  PrCommentInput,
  PrDetail,
  PrMeta,
  PrReviewComment,
} from '@devdigest/shared';
import { AppError, NotFoundError } from '../../platform/errors.js';
import type { PullRow, PullsRepository, RepoRow } from './repository.js';
import { needsDiffStats, toPrDetail, toPrMeta } from './helpers.js';
import { DIFF_STATS_BACKFILL_LIMIT } from './constants.js';

/** The slice of a logger the service needs (Fastify's / pino's fits). */
export interface WarnLogger {
  warn(obj: object, msg: string): void;
}

export interface PullsServiceDeps {
  repo: PullsRepository;
  /** Resolves the GitHub client; rejects when no token is configured. */
  github: () => Promise<GitHubClient>;
  log: WarnLogger;
}

/**
 * F1 — pulls use cases. The ONE place that syncs a repo's PR list from GitHub:
 * both `GET /repos/:id/pulls` (tolerant, local-first) and `POST /repos/:id/poll`
 * (strict) go through `syncFromGitHub`.
 */
export class PullsService {
  constructor(private deps: PullsServiceDeps) {}

  /** Upsert every PR GitHub lists for the repo. Returns how many were synced. */
  async syncFromGitHub(workspaceId: string, repo: RepoRow, gh: GitHubClient): Promise<number> {
    const pulls = await gh.listPullRequests({ owner: repo.owner, name: repo.name });
    for (const pr of pulls) await this.deps.repo.upsertFromList(workspaceId, repo.id, pr);
    return pulls.length;
  }

  /**
   * PR list for a repo. Local-first: sync from GitHub when a token is configured,
   * but never fail the read — already-imported/seeded PRs stay viewable offline.
   */
  async listForRepo(workspaceId: string, repoId: string): Promise<PrMeta[]> {
    const repo = await this.requireRepo(workspaceId, repoId);
    const gh = await this.tryGithub('GitHub client unavailable (no token / offline); serving persisted PRs');

    if (gh) {
      try {
        await this.syncFromGitHub(workspaceId, repo, gh);
      } catch (err) {
        this.deps.log.warn({ err }, 'GitHub PR sync skipped (no token / offline); serving persisted PRs');
      }
    }

    const rows = await this.deps.repo.listByRepo(repo.id);

    // Diff stats aren't on GitHub's PR-list payload, so freshly-imported PRs land
    // with zeroed size/diff. Backfill them from the detail endpoint, capped per
    // request (each is a detail fetch) — the periodic refetch handles the rest.
    if (gh) {
      for (const r of rows.filter(needsDiffStats).slice(0, DIFF_STATS_BACKFILL_LIMIT)) {
        try {
          const detail = await gh.getPullRequest({ owner: repo.owner, name: repo.name }, r.number);
          const stats = {
            additions: detail.additions,
            deletions: detail.deletions,
            filesCount: detail.files_count,
          };
          await this.deps.repo.updateDiffStats(r.id, stats);
          Object.assign(r, stats);
        } catch (err) {
          this.deps.log.warn({ err, number: r.number }, 'PR diff-stat backfill skipped');
        }
      }
    }

    return this.toMetas(workspaceId, rows);
  }

  /** One PR by number, from the local DB only (never touches GitHub). */
  async getByNumber(workspaceId: string, repoId: string, number: number): Promise<PrMeta> {
    const repo = await this.requireRepo(workspaceId, repoId);
    const row = await this.deps.repo.getPullByNumber(workspaceId, repo.id, number);
    if (!row) throw new NotFoundError('Pull request not found');
    const [meta] = await this.toMetas(workspaceId, [row]);
    return meta!;
  }

  /** Manual refresh: sync the PR list and stamp last_polled_at. Never triggers a review. */
  async poll(workspaceId: string, repoId: string): Promise<{ synced: number; reviewTriggered: false }> {
    const repo = await this.requireRepo(workspaceId, repoId);
    const gh = await this.deps.github();
    const synced = await this.syncFromGitHub(workspaceId, repo, gh);
    await this.deps.repo.touchPolled(repo.id);
    return { synced, reviewTriggered: false };
  }

  /**
   * Full PR detail. Refreshes from GitHub when possible; otherwise serves the
   * persisted files/commits/body so PR detail works offline.
   */
  async getDetail(workspaceId: string, prId: string): Promise<PrDetail> {
    const { pr, repo } = await this.requirePrAndRepo(workspaceId, prId);
    try {
      const gh = await this.deps.github();
      const detail = await gh.getPullRequest({ owner: repo.owner, name: repo.name }, pr.number);
      await this.deps.repo.replaceDetail(pr.id, detail);
      return { ...detail, id: pr.id };
    } catch (err) {
      this.deps.log.warn(
        { err },
        'GitHub PR detail refresh skipped (no token / offline); serving persisted detail',
      );
      const [files, commits] = await Promise.all([
        this.deps.repo.listFiles(pr.id),
        this.deps.repo.listCommits(pr.id),
      ]);
      return toPrDetail(pr, files, commits);
    }
  }

  /** Inline review comments, proxied live to GitHub; [] when GitHub is unreachable. */
  async listComments(workspaceId: string, prId: string): Promise<PrReviewComment[]> {
    const { pr, repo } = await this.requirePrAndRepo(workspaceId, prId);
    const gh = await this.tryGithub('GitHub client unavailable; serving no PR comments');
    if (!gh) return [];
    try {
      return await gh.listReviewComments({ owner: repo.owner, name: repo.name }, pr.number);
    } catch (err) {
      this.deps.log.warn({ err }, 'GitHub review-comments fetch skipped (offline / error)');
      return [];
    }
  }

  async postComment(workspaceId: string, prId: string, input: PrCommentInput): Promise<PrReviewComment> {
    const { pr, repo } = await this.requirePrAndRepo(workspaceId, prId);
    let gh: GitHubClient;
    try {
      gh = await this.deps.github();
    } catch {
      throw new AppError('github_unavailable', 'Connect a GitHub token to post comments.', 400);
    }
    try {
      return await gh.createReviewComment({ owner: repo.owner, name: repo.name }, pr.number, {
        commitId: pr.headSha,
        path: input.path,
        line: input.line,
        ...(input.side ? { side: input.side } : {}),
        body: input.body,
        ...(input.in_reply_to != null ? { inReplyTo: input.in_reply_to } : {}),
      });
    } catch (err) {
      // GitHub rejects comments on lines outside the diff / on closed PRs (422).
      const msg = err instanceof Error ? err.message : 'Failed to post the comment to GitHub.';
      throw new AppError('github_comment_failed', msg, 400, { cause: String(err) });
    }
  }

  // ---- internals ----------------------------------------------------------

  /** Rows → list DTOs with the latest review score and settled cost attached. */
  private async toMetas(workspaceId: string, rows: PullRow[]): Promise<PrMeta[]> {
    const prIds = rows.map((r) => r.id);
    const [scores, costs] = await Promise.all([
      this.deps.repo.latestReviewScores(prIds),
      this.deps.repo.settledCostByPr(workspaceId, prIds),
    ]);
    const now = Date.now();
    return rows.map((r) =>
      toPrMeta(r, { score: scores.get(r.id) ?? null, costUsd: costs.get(r.id) ?? null, now }),
    );
  }

  private async requireRepo(workspaceId: string, repoId: string): Promise<RepoRow> {
    const repo = await this.deps.repo.getRepo(workspaceId, repoId);
    if (!repo) throw new NotFoundError('Repo not found');
    return repo;
  }

  private async requirePrAndRepo(workspaceId: string, prId: string) {
    const pr = await this.deps.repo.getPull(workspaceId, prId);
    if (!pr) throw new NotFoundError('Pull request not found');
    const repo = await this.deps.repo.getRepoById(pr.repoId);
    if (!repo) throw new NotFoundError('Repo not found');
    return { pr, repo };
  }

  private async tryGithub(warning: string): Promise<GitHubClient | null> {
    try {
      return await this.deps.github();
    } catch (err) {
      this.deps.log.warn({ err }, warning);
      return null;
    }
  }
}
