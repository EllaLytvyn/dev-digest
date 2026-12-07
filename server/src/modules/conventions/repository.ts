import { and, asc, desc, eq, or } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import type { ConventionRow } from '../../db/rows.js';
import type { DecidedConvention, Evidence, VerifiedCandidate } from './helpers.js';

/**
 * Conventions data access. Owns `conventions` and the `repos.conventions_*` scan
 * columns. Workspace-scoped throughout.
 */

export interface SaveScan {
  workspaceId: string;
  repoId: string;
  sampleFiles: number;
  sha: string | null;
  /** Called under the repo lock with the rows decided by then. */
  select: (decided: DecidedConvention[]) => VerifiedCandidate[];
}

export interface UpdateConvention {
  rule?: string;
  accepted?: boolean;
  rejected?: boolean;
  evidence?: Omit<Evidence, 'path'> & { sha: string | null };
}

export class ConventionsRepository {
  constructor(private db: Db) {}

  async list(workspaceId: string, repoId: string): Promise<ConventionRow[]> {
    return this.db
      .select()
      .from(t.conventions)
      .where(and(eq(t.conventions.workspaceId, workspaceId), eq(t.conventions.repoId, repoId)))
      .orderBy(desc(t.conventions.confidence), asc(t.conventions.rule), asc(t.conventions.id));
  }

  async getById(workspaceId: string, id: string): Promise<ConventionRow | undefined> {
    const [row] = await this.db
      .select()
      .from(t.conventions)
      .where(and(eq(t.conventions.workspaceId, workspaceId), eq(t.conventions.id, id)));
    return row;
  }

  /**
   * Replace the undecided candidates of a repo and stamp the scan, in one
   * transaction. Accepted and rejected rows stay. The repo row lock makes parallel
   * scans take turns, so they cannot both insert the same candidates.
   */
  async saveScan(scan: SaveScan): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      const mine = and(eq(t.repos.workspaceId, scan.workspaceId), eq(t.repos.id, scan.repoId));
      const [repo] = await tx.select({ id: t.repos.id }).from(t.repos).where(mine).for('no key update');
      if (!repo) return false;

      const ofRepo = and(
        eq(t.conventions.workspaceId, scan.workspaceId),
        eq(t.conventions.repoId, scan.repoId),
      );
      await tx
        .delete(t.conventions)
        .where(and(ofRepo, eq(t.conventions.accepted, false), eq(t.conventions.rejected, false)));
      // Read AFTER the delete: a decision made while it waited has kept its row.
      const decided = await tx
        .select()
        .from(t.conventions)
        .where(and(ofRepo, or(eq(t.conventions.accepted, true), eq(t.conventions.rejected, true))));

      const fresh = scan.select(decided);
      if (fresh.length > 0) {
        await tx.insert(t.conventions).values(
          fresh.map((c) => ({
            workspaceId: scan.workspaceId,
            repoId: scan.repoId,
            rule: c.rule,
            category: c.category,
            confidence: c.confidence,
            evidencePath: c.evidence.path,
            evidenceSnippet: c.evidence.snippet,
            evidenceStartLine: c.evidence.startLine,
            evidenceEndLine: c.evidence.endLine,
            evidenceSha: scan.sha,
          })),
        );
      }
      await tx
        .update(t.repos)
        .set({
          conventionsScannedAt: new Date(),
          conventionsSampleFiles: scan.sampleFiles,
        })
        .where(mine);
      return true;
    });
  }

  /** Patch one candidate. An empty patch returns the row as is (Drizzle throws on an empty set). */
  async update(workspaceId: string, id: string, patch: UpdateConvention): Promise<ConventionRow | undefined> {
    const mine = and(eq(t.conventions.workspaceId, workspaceId), eq(t.conventions.id, id));
    const changes = {
      ...(patch.rule !== undefined ? { rule: patch.rule } : {}),
      ...(patch.accepted !== undefined ? { accepted: patch.accepted } : {}),
      ...(patch.rejected !== undefined ? { rejected: patch.rejected } : {}),
      ...(patch.evidence
        ? {
            evidenceSnippet: patch.evidence.snippet,
            evidenceStartLine: patch.evidence.startLine,
            evidenceEndLine: patch.evidence.endLine,
            evidenceSha: patch.evidence.sha,
          }
        : {}),
    };
    const [row] =
      Object.keys(changes).length === 0
        ? await this.db.select().from(t.conventions).where(mine)
        : await this.db.update(t.conventions).set(changes).where(mine).returning();
    return row;
  }
}
