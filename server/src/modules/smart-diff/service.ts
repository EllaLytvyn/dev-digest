import type { SmartDiff } from '@devdigest/shared';
import { NotFoundError } from '../../platform/errors.js';
import { buildSmartDiff, latestReviewFindings, type DiffFileInput, type ReviewWithFindings } from './helpers.js';

export interface SmartDiffServiceDeps {
  repo: {
    getPull(workspaceId: string, prId: string): Promise<{ id: string } | undefined>;
    getPrFiles(prId: string): Promise<DiffFileInput[]>;
    reviewsForPull(prId: string): Promise<ReviewWithFindings[]>;
  };
}

/** Smart Diff: role grouping of PR files + finding lines of the latest reviews. DB-only, no LLM. */
export class SmartDiffService {
  constructor(private readonly deps: SmartDiffServiceDeps) {}

  async get(workspaceId: string, prId: string): Promise<SmartDiff> {
    const { repo } = this.deps;
    const pull = await repo.getPull(workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');
    const [files, reviews] = await Promise.all([repo.getPrFiles(prId), repo.reviewsForPull(prId)]);
    return buildSmartDiff(files, latestReviewFindings(reviews));
  }
}
