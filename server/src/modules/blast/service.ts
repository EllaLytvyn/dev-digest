import type { BlastRadius } from '@devdigest/shared';
import { NotFoundError } from '../../platform/errors.js';
import { emptyBlast, NOT_INDEXED, toBlastRadius, type BlastInput } from './helpers.js';

export interface BlastServiceDeps {
  repo: {
    getPull(workspaceId: string, prId: string): Promise<{ repoId: string } | undefined>;
    getPrFiles(prId: string): Promise<{ path: string }[]>;
  };
  repoIntel: {
    getIndexState(repoId: string): Promise<{ status: string }>;
    getBlastRadius(
      repoId: string,
      changedFiles: string[],
      opts?: { maxCallers?: number },
    ): Promise<BlastInput & { degraded?: boolean }>;
  };
  /** `config.repoIntelEnabled`. Off → the facade would ignore the index. */
  indexEnabled: boolean;
}

/** Blast radius of a PR, read from the repo index. DB-only, no LLM. */
export class BlastService {
  constructor(private readonly deps: BlastServiceDeps) {}

  async get(workspaceId: string, prId: string): Promise<BlastRadius> {
    const { repo, repoIntel, indexEnabled } = this.deps;
    const pull = await repo.getPull(workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');

    // Without an index the facade greps the clone once per symbol: slow and imprecise. Say so instead.
    const { status } = await repoIntel.getIndexState(pull.repoId);
    if (!indexEnabled || (status !== 'full' && status !== 'partial')) return emptyBlast(NOT_INDEXED);

    const paths = (await repo.getPrFiles(prId)).map((f) => f.path);
    if (paths.length === 0) return toBlastRadius({ changedSymbols: [], callers: [] });
    return toBlastRadius(await repoIntel.getBlastRadius(pull.repoId, paths, { maxCallers: Infinity }));
  }
}
