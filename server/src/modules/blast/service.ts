import type { BlastDegradedReason, PrBlast } from '@devdigest/shared';
import { NotFoundError } from '../../platform/errors.js';
import { MAX_CALLERS_PER_SYMBOL } from '../repo-intel/constants.js';
import { blastReason, emptyPrBlast, isReadable, toPrBlast, type BlastInput } from './helpers.js';

export interface BlastServiceDeps {
  repo: {
    getPull(workspaceId: string, prId: string): Promise<{ repoId: string } | undefined>;
    getPrFiles(prId: string): Promise<{ path: string }[]>;
  };
  repoIntel: {
    getIndexState(repoId: string): Promise<{
      status: string;
      lastIndexedSha: string;
      degradedReason?: BlastDegradedReason | undefined;
    }>;
    getBlastRadius(
      repoId: string,
      changedFiles: string[],
      opts?: { maxCallers?: number },
    ): Promise<BlastInput & { degraded?: boolean; reason?: BlastDegradedReason | undefined }>;
  };
  /** `config.repoIntelEnabled`. Off → the facade would ignore the index. */
  indexEnabled: boolean;
}

/** Structured request logger (pino-shaped). */
export interface BlastLog {
  info(fields: object, msg: string): void;
}

/** Blast radius of a PR, read from the repo index. DB-only, no LLM. */
export class BlastService {
  constructor(private readonly deps: BlastServiceDeps) {}

  async get(workspaceId: string, prId: string, log: BlastLog): Promise<PrBlast> {
    const started = Date.now();
    const { repo, repoIntel, indexEnabled } = this.deps;
    const pull = await repo.getPull(workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');

    const state = await repoIntel.getIndexState(pull.repoId);
    const reason = blastReason(indexEnabled, state);
    const indexedSha = state.lastIndexedSha || null;

    let indexRead = false;
    let blast: PrBlast;
    if (!isReadable(reason)) {
      // Without an index the facade greps the clone once per symbol: slow and imprecise. Say so instead.
      blast = emptyPrBlast(reason as BlastDegradedReason, indexedSha);
    } else {
      const paths = (await repo.getPrFiles(prId)).map((f) => f.path);
      if (paths.length === 0) {
        blast = toPrBlast({ changedSymbols: [], callers: [] }, { reason, indexedSha, maxCallersPerSymbol: MAX_CALLERS_PER_SYMBOL });
      } else {
        indexRead = true;
        const result = await repoIntel.getBlastRadius(pull.repoId, paths, { maxCallers: Infinity });
        blast = result.degraded
          ? emptyPrBlast(result.reason ?? 'no_data', indexedSha)
          : toPrBlast(result, { reason, indexedSha, maxCallersPerSymbol: MAX_CALLERS_PER_SYMBOL });
      }
    }

    log.info(
      {
        event: 'blast_radius',
        pr_id: prId,
        repo_id: pull.repoId,
        index_status: state.status,
        index_read: indexRead,
        indexed_sha: blast.indexed_sha,
        reason: blast.reason,
        symbols: blast.downstream.length,
        callers: blast.downstream.reduce((n, d) => n + d.callers_total, 0),
        endpoints: new Set(blast.downstream.flatMap((d) => d.endpoints_affected)).size,
        crons: new Set(blast.downstream.flatMap((d) => d.crons_affected)).size,
        duration_ms: Date.now() - started,
      },
      'blast radius served',
    );
    return blast;
  }
}
