import { pgTable, uuid, text, integer, jsonb, timestamp, numeric, index, boolean, primaryKey } from 'drizzle-orm/pg-core';
import { workspaces } from './core';
import { agents } from './agents';
import { pullRequests } from './pulls';
import { skills } from './skills';

// ============================================================ Observability

export const agentRuns = pgTable('agent_runs', {
  id: uuid('id').primaryKey().defaultRandom(),
  workspaceId: uuid('workspace_id')
    .notNull()
    .references(() => workspaces.id, { onDelete: 'cascade' }),
  agentId: uuid('agent_id').references(() => agents.id, { onDelete: 'set null' }),
  prId: uuid('pr_id').references(() => pullRequests.id, { onDelete: 'set null' }),
  ranAt: timestamp('ran_at', { withTimezone: true }).defaultNow().notNull(),
  provider: text('provider'),
  model: text('model'),
  durationMs: integer('duration_ms'),
  tokensIn: integer('tokens_in'),
  tokensOut: integer('tokens_out'),
  /** Run cost in USD (OpenRouter usage.cost, else PriceBook estimate); null = unknown.
   *  NUMERIC, not float: money must sum exactly (skill postgresql-table-design) —
   *  double precision summed 3 runs to 0.0006305600000000001. mode 'number' keeps
   *  the TS type a number (postgres-js would otherwise return a string). */
  costUsd: numeric('cost_usd', { precision: 14, scale: 10, mode: 'number' }),
  status: text('status'),
  /** Failure reason when status='failed' (LLM/API error, timeout, quota, …). */
  error: text('error'),
  source: text('source', { enum: ['local', 'ci'] }).notNull().default('local'),
  findingsCount: integer('findings_count'),
  grounding: text('grounding'),
  /** Review score (0-100) for this run; null on failed/cancelled runs. */
  score: integer('score'),
  /** Findings that tripped the agent's gate (severity ≥ ciFailOn). */
  blockers: integer('blockers'),
}, (t) => ({
  // FKs are not indexed by Postgres: runs are listed per PR, and deleting an
  // agent sets agent_id null across its runs.
  prIdx: index('agent_runs_pr_id_idx').on(t.prId),
  agentIdx: index('agent_runs_agent_id_idx').on(t.agentId),
}));

/** Whole trace of one run as a SINGLE jsonb document. */
export const runTraces = pgTable('run_traces', {
  runId: uuid('run_id')
    .primaryKey()
    .references(() => agentRuns.id, { onDelete: 'cascade' }),
  trace: jsonb('trace').notNull(),
});

/**
 * Which skills a run had (M2): one row per skill LINKED to the agent when the run
 * started — its version, its position in the prompt and whether it was injected
 * (false = linked but globally disabled). Source of the skill Stats tab and of
 * reproducibility (the exact skill text = skill_versions at skill_version).
 */
export const agentRunSkills = pgTable(
  'agent_run_skills',
  {
    runId: uuid('run_id')
      .notNull()
      .references(() => agentRuns.id, { onDelete: 'cascade' }),
    skillId: uuid('skill_id')
      .notNull()
      .references(() => skills.id, { onDelete: 'cascade' }),
    skillVersion: integer('skill_version').notNull(),
    position: integer('position').notNull(),
    injected: boolean('injected').notNull(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.runId, t.skillId] }),
    // The PK covers run_id lookups; stats query by skill_id (and the cascade).
    skillIdx: index('agent_run_skills_skill_id_idx').on(t.skillId),
  }),
);

export const multiAgentRuns = pgTable('multi_agent_runs', {
  id: uuid('id').primaryKey().defaultRandom(),
  workspaceId: uuid('workspace_id')
    .notNull()
    .references(() => workspaces.id, { onDelete: 'cascade' }),
  prId: uuid('pr_id')
    .notNull()
    .references(() => pullRequests.id, { onDelete: 'cascade' }),
  ranAt: timestamp('ran_at', { withTimezone: true }).defaultNow().notNull(),
});
