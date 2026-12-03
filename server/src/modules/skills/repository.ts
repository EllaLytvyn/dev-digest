import { and, asc, count, desc, eq, gte, sql, type SQL } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import type { SkillRow, SkillVersionRow } from '../../db/rows.js';
import type { SkillSource, SkillType } from '@devdigest/shared';
import { DONE_RUN_STATUS, INITIAL_SKILL_VERSION, STATS_WINDOW_DAYS } from './constants.js';
import { isSkillContentChange } from './helpers.js';

export type { SkillRow, SkillVersionRow };

/**
 * M2 — skills data access. Owns `skills` and `skill_versions`; reads
 * `agent_skills`, `agent_run_skills`, `agent_runs`, `reviews`, `findings` for the
 * computed counters and stats (D5: never stored). Workspace-scoped throughout.
 */

export interface InsertSkill {
  workspaceId: string;
  name: string;
  description: string;
  type: SkillType;
  source: SkillSource;
  body: string;
  enabled: boolean;
  evidenceFiles?: string[] | null;
  versionMessage: string | null;
}

export interface UpdateSkill {
  name?: string;
  description?: string;
  type?: SkillType;
  body?: string;
  enabled?: boolean;
  versionMessage: string | null;
}

export type RestoreResult =
  | { kind: 'ok'; row: SkillRow }
  | { kind: 'skill_not_found' }
  | { kind: 'version_not_found' }
  | { kind: 'is_current' };

/** Per-skill run counts in the stats window (pull rate). */
export interface PullCounts {
  total: number;
  injected: number;
}

/** Per-skill finding counts of injected runs in the stats window (accept rate). */
export interface DecisionCounts {
  findings: number;
  accepted: number;
  dismissed: number;
}

export interface SkillStatsRaw extends PullCounts, DecisionCounts {
  agents: { id: string; name: string }[];
  byCategory: Map<string, number>;
}

// "The later decision wins" when a finding has both timestamps.
const ACCEPTED = sql`${t.findings.acceptedAt} is not null and (${t.findings.dismissedAt} is null or ${t.findings.acceptedAt} >= ${t.findings.dismissedAt})`;
const DISMISSED = sql`${t.findings.dismissedAt} is not null and (${t.findings.acceptedAt} is null or ${t.findings.dismissedAt} > ${t.findings.acceptedAt})`;

/** Done runs of the workspace inside the stats window. */
function inWindow(workspaceId: string): SQL {
  return and(
    eq(t.agentRuns.workspaceId, workspaceId),
    eq(t.agentRuns.status, DONE_RUN_STATUS),
    gte(t.agentRuns.ranAt, sql`now() - make_interval(days => ${STATS_WINDOW_DAYS})`),
  )!;
}

const countIf = (cond: SQL) => sql<number>`count(*) filter (where ${cond})`.mapWith(Number);

export class SkillsRepository {
  constructor(private db: Db) {}

  async list(workspaceId: string): Promise<SkillRow[]> {
    return this.db
      .select()
      .from(t.skills)
      .where(eq(t.skills.workspaceId, workspaceId))
      .orderBy(desc(t.skills.createdAt), asc(t.skills.name));
  }

  async getById(workspaceId: string, id: string): Promise<SkillRow | undefined> {
    const [row] = await this.db
      .select()
      .from(t.skills)
      .where(and(eq(t.skills.workspaceId, workspaceId), eq(t.skills.id, id)));
    return row;
  }

  /** Insert a skill AND its v1 body snapshot in one transaction. */
  async insert(values: InsertSkill): Promise<SkillRow> {
    return this.db.transaction(async (tx) => {
      const [row] = await tx
        .insert(t.skills)
        .values({
          workspaceId: values.workspaceId,
          name: values.name,
          description: values.description,
          type: values.type,
          source: values.source,
          body: values.body,
          enabled: values.enabled,
          evidenceFiles: values.evidenceFiles ?? null,
          version: INITIAL_SKILL_VERSION,
        })
        .returning();
      await tx.insert(t.skillVersions).values({
        skillId: row!.id,
        version: INITIAL_SKILL_VERSION,
        body: row!.body,
        message: values.versionMessage,
      });
      return row!;
    });
  }

  /**
   * Update a skill. A content change (name/description/type/body) or a version
   * message bumps the version and snapshots the body; `enabled` alone does not. The row lock
   * serializes concurrent edits (INSIGHTS "Read-then-write agent version bump").
   */
  async update(workspaceId: string, id: string, patch: UpdateSkill): Promise<SkillRow | undefined> {
    return this.db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(t.skills)
        .where(and(eq(t.skills.workspaceId, workspaceId), eq(t.skills.id, id)))
        .for('update');
      if (!existing) return undefined;

      const newVersion = patch.versionMessage !== null || isSkillContentChange(existing, patch);
      const nextVersion = existing.version + 1;
      const changes = {
        ...(patch.name !== undefined ? { name: patch.name } : {}),
        ...(patch.description !== undefined ? { description: patch.description } : {}),
        ...(patch.type !== undefined ? { type: patch.type } : {}),
        ...(patch.body !== undefined ? { body: patch.body } : {}),
        ...(patch.enabled !== undefined ? { enabled: patch.enabled } : {}),
        ...(newVersion ? { version: nextVersion } : {}),
      };
      // Drizzle throws on an empty set(), e.g. for a blank version message alone.
      if (Object.keys(changes).length === 0) return existing;
      const [row] = await tx
        .update(t.skills)
        .set(changes)
        .where(eq(t.skills.id, id))
        .returning();

      if (newVersion && row) {
        await tx.insert(t.skillVersions).values({
          skillId: id,
          version: nextVersion,
          body: row.body,
          message: patch.versionMessage,
        });
      }
      return row;
    });
  }

  /** New version whose body is that of `version`; the old snapshot is untouched. */
  async restore(
    workspaceId: string,
    id: string,
    version: number,
    message: string,
  ): Promise<RestoreResult> {
    return this.db.transaction(async (tx): Promise<RestoreResult> => {
      const [existing] = await tx
        .select()
        .from(t.skills)
        .where(and(eq(t.skills.workspaceId, workspaceId), eq(t.skills.id, id)))
        .for('update');
      if (!existing) return { kind: 'skill_not_found' };
      if (existing.version === version) return { kind: 'is_current' };

      const [snapshot] = await tx
        .select()
        .from(t.skillVersions)
        .where(and(eq(t.skillVersions.skillId, id), eq(t.skillVersions.version, version)));
      if (!snapshot) return { kind: 'version_not_found' };

      const nextVersion = existing.version + 1;
      const [row] = await tx
        .update(t.skills)
        .set({ body: snapshot.body, version: nextVersion })
        .where(eq(t.skills.id, id))
        .returning();
      await tx.insert(t.skillVersions).values({
        skillId: id,
        version: nextVersion,
        body: snapshot.body,
        message,
      });
      return { kind: 'ok', row: row! };
    });
  }

  /** Delete a skill (scoped). Versions, agent links and run records cascade. */
  async deleteById(workspaceId: string, id: string): Promise<boolean> {
    const rows = await this.db
      .delete(t.skills)
      .where(and(eq(t.skills.workspaceId, workspaceId), eq(t.skills.id, id)))
      .returning({ id: t.skills.id });
    return rows.length > 0;
  }

  /** Body snapshots, newest version first. Caller checks workspace ownership. */
  async listVersions(skillId: string): Promise<SkillVersionRow[]> {
    return this.db
      .select()
      .from(t.skillVersions)
      .where(eq(t.skillVersions.skillId, skillId))
      .orderBy(desc(t.skillVersions.version));
  }

  // ---------------------------------------------------------------- counters

  /** agent_count per skill of the workspace (one GROUP BY). */
  async agentCounts(workspaceId: string): Promise<Map<string, number>> {
    const rows = await this.db
      .select({ skillId: t.agentSkills.skillId, n: count() })
      .from(t.agentSkills)
      .innerJoin(t.skills, eq(t.agentSkills.skillId, t.skills.id))
      .where(eq(t.skills.workspaceId, workspaceId))
      .groupBy(t.agentSkills.skillId);
    return new Map(rows.map((r) => [r.skillId, r.n]));
  }

  /** Run counts per skill in the window: all agent_run_skills rows vs injected ones. */
  async pullCounts(workspaceId: string, skillId?: string): Promise<Map<string, PullCounts>> {
    const rows = await this.db
      .select({
        skillId: t.agentRunSkills.skillId,
        total: count(),
        injected: countIf(sql`${t.agentRunSkills.injected}`),
      })
      .from(t.agentRunSkills)
      .innerJoin(t.agentRuns, eq(t.agentRunSkills.runId, t.agentRuns.id))
      .where(
        and(
          inWindow(workspaceId),
          skillId !== undefined ? eq(t.agentRunSkills.skillId, skillId) : undefined,
        ),
      )
      .groupBy(t.agentRunSkills.skillId);
    return new Map(rows.map((r) => [r.skillId, { total: r.total, injected: r.injected }]));
  }

  /** Finding counts per skill over runs in the window that injected the skill. */
  async decisionCounts(workspaceId: string, skillId?: string): Promise<Map<string, DecisionCounts>> {
    const rows = await this.db
      .select({
        skillId: t.agentRunSkills.skillId,
        findings: count(),
        accepted: countIf(ACCEPTED),
        dismissed: countIf(DISMISSED),
      })
      .from(t.agentRunSkills)
      .innerJoin(t.agentRuns, eq(t.agentRunSkills.runId, t.agentRuns.id))
      .innerJoin(t.reviews, eq(t.reviews.runId, t.agentRuns.id))
      .innerJoin(t.findings, eq(t.findings.reviewId, t.reviews.id))
      .where(
        and(
          inWindow(workspaceId),
          eq(t.agentRunSkills.injected, true),
          skillId !== undefined ? eq(t.agentRunSkills.skillId, skillId) : undefined,
        ),
      )
      .groupBy(t.agentRunSkills.skillId);
    return new Map(
      rows.map((r) => [
        r.skillId,
        { findings: r.findings, accepted: r.accepted, dismissed: r.dismissed },
      ]),
    );
  }

  /** Everything the Stats tab needs for one skill (caller checks ownership). */
  async stats(workspaceId: string, skillId: string): Promise<SkillStatsRaw> {
    const [agents, pulls, decisions, categories] = await Promise.all([
      this.db
        .select({ id: t.agents.id, name: t.agents.name })
        .from(t.agentSkills)
        .innerJoin(t.agents, eq(t.agentSkills.agentId, t.agents.id))
        .where(and(eq(t.agentSkills.skillId, skillId), eq(t.agents.workspaceId, workspaceId)))
        .orderBy(asc(t.agents.name)),
      this.pullCounts(workspaceId, skillId),
      this.decisionCounts(workspaceId, skillId),
      this.db
        .select({ category: t.findings.category, n: count() })
        .from(t.agentRunSkills)
        .innerJoin(t.agentRuns, eq(t.agentRunSkills.runId, t.agentRuns.id))
        .innerJoin(t.reviews, eq(t.reviews.runId, t.agentRuns.id))
        .innerJoin(t.findings, eq(t.findings.reviewId, t.reviews.id))
        .where(
          and(
            inWindow(workspaceId),
            eq(t.agentRunSkills.injected, true),
            eq(t.agentRunSkills.skillId, skillId),
          ),
        )
        .groupBy(t.findings.category),
    ]);
    const pull = pulls.get(skillId) ?? { total: 0, injected: 0 };
    const decided = decisions.get(skillId) ?? { findings: 0, accepted: 0, dismissed: 0 };
    return {
      agents,
      ...pull,
      ...decided,
      byCategory: new Map(categories.map((c) => [c.category, c.n])),
    };
  }
}
