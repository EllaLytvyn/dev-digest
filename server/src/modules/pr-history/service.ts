import type { PrHistory } from '@devdigest/shared';
import type { PrHistoryReader } from '../../adapters/github/pr-history.js';
import { AppError, ExternalServiceError, NotFoundError } from '../../platform/errors.js';
import { COMMITS_PER_FILE, MAX_HISTORY_FILES, MAX_PRIOR_PRS } from './constants.js';
import { pickPaths, toPrHistory } from './helpers.js';

export interface PrHistoryServiceDeps {
  repo: {
    getPull(
      workspaceId: string,
      prId: string,
    ): Promise<{ id: string; repoId: string; number: number; base: string } | undefined>;
    getPrFiles(prId: string): Promise<{ path: string; additions: number; deletions: number }[]>;
    getRepo(repoId: string): Promise<{ owner: string; name: string } | undefined>;
  };
  /** Lazy: resolving the reader needs the GitHub token (ConfigError without it). */
  reader: () => Promise<PrHistoryReader>;
}

export interface PrHistoryLog {
  warn(obj: Record<string, unknown>, msg: string): void;
}

/** Merged PRs that touched the same files as this PR. */
export class PrHistoryService {
  constructor(private readonly deps: PrHistoryServiceDeps) {}

  async get(workspaceId: string, prId: string, log?: PrHistoryLog): Promise<PrHistory> {
    const { repo, reader } = this.deps;
    const pull = await repo.getPull(workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');
    const files = await repo.getPrFiles(prId);
    if (files.length === 0) return { history: [] };
    const repoRow = await repo.getRepo(pull.repoId);
    if (!repoRow) throw new NotFoundError('Repository not found');

    try {
      const rows = await (await reader()).mergedPrsTouching(
        { owner: repoRow.owner, name: repoRow.name },
        {
          baseBranch: pull.base,
          paths: pickPaths(files, MAX_HISTORY_FILES),
          commitsPerFile: COMMITS_PER_FILE,
        },
      );
      return toPrHistory(rows, { excludeNumber: pull.number, limit: MAX_PRIOR_PRS });
    } catch (err) {
      if (err instanceof AppError) throw err;
      const status = (err as { status?: unknown })?.status;
      log?.warn(
        {
          pr_id: prId,
          http_status: typeof status === 'number' ? status : undefined,
          error: err instanceof Error ? err.name : 'UnknownError',
        },
        'pr-history: GitHub request failed',
      );
      throw new ExternalServiceError('Could not load pull request history from GitHub');
    }
  }
}
