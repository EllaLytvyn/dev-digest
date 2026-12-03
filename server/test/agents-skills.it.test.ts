import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import type { Agent } from '@devdigest/shared';
import * as t from '../src/db/schema.js';
import { MockGitClient, MockGitHubClient } from '../src/adapters/mocks.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

if (!hasDocker) {
  // eslint-disable-next-line no-console
  console.warn('[agents-skills] Docker not available — skipping integration tests.');
}

/**
 * M2 — the agent side of skills: `skill_count` on the Agent DTO (computed on
 * read, AC-S5) and `POST /agents/:id/skills` rejecting foreign / unknown /
 * duplicate skill ids with 422 while leaving the links untouched (AC-S6).
 * Skills are inserted straight into `skills` (independent of the /skills API).
 */
d('agents ⇄ skills (M2)', () => {
  let pg: PgFixture;
  let workspaceId: string;
  let otherWorkspaceId: string;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db
      .select({ id: t.workspaces.id })
      .from(t.workspaces)
      .where(eq(t.workspaces.name, 'default'));
    workspaceId = ws!.id;
    const [other] = await pg.handle.db.insert(t.workspaces).values({ name: 'other' }).returning();
    otherWorkspaceId = other!.id;
  });
  afterAll(async () => {
    await pg?.stop();
  });

  function makeApp() {
    const config = loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);
    return buildApp({
      config,
      db: pg.handle.db,
      overrides: { git: new MockGitClient(), github: new MockGitHubClient() },
    });
  }

  let seq = 0;
  async function mkSkill(wsId: string) {
    const name = `skill-${seq++}`;
    const [row] = await pg.handle.db
      .insert(t.skills)
      .values({
        workspaceId: wsId,
        name,
        description: `Flag what ${name} covers.`,
        type: 'rubric',
        source: 'manual',
        body: `Rule body of ${name}.`,
        enabled: true,
      })
      .returning();
    return row!;
  }

  async function mkAgent(app: Awaited<ReturnType<typeof makeApp>>, name: string) {
    const res = await app.inject({
      method: 'POST',
      url: '/agents',
      payload: { name, provider: 'openai', model: 'gpt-4o-mini', system_prompt: 'Review.' },
    });
    expect(res.statusCode).toBe(201);
    return res.json() as { id: string; skill_count?: number };
  }

  async function linkIds(app: Awaited<ReturnType<typeof makeApp>>, agentId: string) {
    const res = await app.inject({ method: 'GET', url: `/agents/${agentId}/skills` });
    expect(res.statusCode).toBe(200);
    return (res.json() as { skill_id: string }[]).map((l) => l.skill_id);
  }

  it('GET /agents and GET /agents/:id carry run stats over finished runs only', async () => {
    const app = await makeApp();
    const agent = await mkAgent(app, 'Measured');
    const bare = await mkAgent(app, 'Never ran');
    const [repo] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId, owner: 'o', name: 'stats', fullName: 'o/stats' })
      .returning();
    const [pr] = await pg.handle.db
      .insert(t.pullRequests)
      .values({ workspaceId, repoId: repo!.id, number: 1, title: 't', author: 'a', branch: 'b', base: 'main', headSha: 's' })
      .returning();
    const run = async (status: string, costUsd: number | null) => {
      const [row] = await pg.handle.db
        .insert(t.agentRuns)
        .values({ workspaceId, agentId: agent.id, prId: pr!.id, status, costUsd })
        .returning();
      return row!.id;
    };
    const first = await run('done', 0.01);
    await run('done', 0.03);
    await run('done', null); // unknown cost: counted as a run, not in the average
    await run('failed', 5);
    const [review] = await pg.handle.db
      .insert(t.reviews)
      .values({ workspaceId, prId: pr!.id, agentId: agent.id, runId: first, kind: 'review' })
      .returning();
    const now = new Date();
    const finding = { reviewId: review!.id, file: 'a.ts', startLine: 1, endLine: 1, severity: 'WARNING' as const, category: 'bug' as const, title: 't', rationale: 'r', confidence: 1 };
    await pg.handle.db.insert(t.findings).values([
      { ...finding, acceptedAt: now },
      { ...finding, dismissedAt: now },
      { ...finding, dismissedAt: now },
      { ...finding, dismissedAt: now },
      finding, // not decided
    ]);

    const list = (await app.inject({ method: 'GET', url: '/agents' })).json() as Agent[];
    const expected = { run_count: 3, accept_rate: 0.25, avg_cost_usd: 0.02 };
    expect(list.find((a) => a.id === agent.id)).toMatchObject(expected);
    expect((await app.inject({ method: 'GET', url: `/agents/${agent.id}` })).json()).toMatchObject(expected);
    expect(list.find((a) => a.id === bare.id)).toMatchObject({ run_count: 0, accept_rate: null, avg_cost_usd: null });
    await app.close();
  });

  it('GET /agents and GET /agents/:id carry the computed skill_count', async () => {
    const app = await makeApp();
    const withSkills = await mkAgent(app, 'Counted');
    const bare = await mkAgent(app, 'Bare');
    expect(bare.skill_count).toBe(0);
    const [s1, s2] = [await mkSkill(workspaceId), await mkSkill(workspaceId)];

    const set = await app.inject({
      method: 'POST',
      url: `/agents/${withSkills.id}/skills`,
      payload: { skill_ids: [s1.id, s2.id] },
    });
    expect(set.statusCode).toBe(200);

    const list = (await app.inject({ method: 'GET', url: '/agents' })).json() as {
      id: string;
      skill_count: number;
    }[];
    expect(list.every((a) => typeof a.skill_count === 'number')).toBe(true);
    expect(list.find((a) => a.id === withSkills.id)!.skill_count).toBe(2);
    expect(list.find((a) => a.id === bare.id)!.skill_count).toBe(0);

    const one = (await app.inject({ method: 'GET', url: `/agents/${withSkills.id}` })).json();
    expect(one.skill_count).toBe(2);
    const none = (await app.inject({ method: 'GET', url: `/agents/${bare.id}` })).json();
    expect(none.skill_count).toBe(0);

    await app.close();
  });

  it('rejects a skill from another workspace (422) and leaves the links unchanged', async () => {
    const app = await makeApp();
    const agent = await mkAgent(app, 'Tenant-safe');
    const mine = await mkSkill(workspaceId);
    const foreign = await mkSkill(otherWorkspaceId);
    await app.inject({
      method: 'POST',
      url: `/agents/${agent.id}/skills`,
      payload: { skill_ids: [mine.id] },
    });

    const setRes = await app.inject({
      method: 'POST',
      url: `/agents/${agent.id}/skills`,
      payload: { skill_ids: [mine.id, foreign.id] },
    });
    expect(setRes.statusCode).toBe(422);
    expect(await linkIds(app, agent.id)).toEqual([mine.id]);

    const linkRes = await app.inject({
      method: 'POST',
      url: `/agents/${agent.id}/skills`,
      payload: { skill_id: foreign.id },
    });
    expect(linkRes.statusCode).toBe(422);
    expect(await linkIds(app, agent.id)).toEqual([mine.id]);

    await app.close();
  });

  it('rejects an unknown skill id (422), for both set and single link', async () => {
    const app = await makeApp();
    const agent = await mkAgent(app, 'Unknown-safe');
    const mine = await mkSkill(workspaceId);
    const unknown = '00000000-0000-4000-8000-000000000000';

    const setRes = await app.inject({
      method: 'POST',
      url: `/agents/${agent.id}/skills`,
      payload: { skill_ids: [mine.id, unknown] },
    });
    expect(setRes.statusCode).toBe(422);
    const linkRes = await app.inject({
      method: 'POST',
      url: `/agents/${agent.id}/skills`,
      payload: { skill_id: unknown },
    });
    expect(linkRes.statusCode).toBe(422);
    expect(await linkIds(app, agent.id)).toEqual([]);

    await app.close();
  });

  it('rejects duplicate ids (422) instead of failing on the primary key', async () => {
    const app = await makeApp();
    const agent = await mkAgent(app, 'Dupe-safe');
    const [s1, s2] = [await mkSkill(workspaceId), await mkSkill(workspaceId)];
    await app.inject({
      method: 'POST',
      url: `/agents/${agent.id}/skills`,
      payload: { skill_ids: [s1.id, s2.id] },
    });

    const res = await app.inject({
      method: 'POST',
      url: `/agents/${agent.id}/skills`,
      payload: { skill_ids: [s2.id, s2.id] },
    });
    expect(res.statusCode).toBe(422);
    expect(await linkIds(app, agent.id)).toEqual([s1.id, s2.id]);

    await app.close();
  });

  it('parallel saves all succeed and leave exactly one of the sent sets', async () => {
    const app = await makeApp();
    const agent = await mkAgent(app, 'Parallel');
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) ids.push((await mkSkill(workspaceId)).id);
    // Unticking skills quickly: each save drops one more from the end.
    const sets = [5, 4, 3, 2, 1].map((n) => ids.slice(0, n));
    const save = (skill_ids: string[]) =>
      app.inject({ method: 'POST', url: `/agents/${agent.id}/skills`, payload: { skill_ids } });
    await save(ids);

    for (let round = 0; round < 5; round++) {
      const res = await Promise.all(sets.map(save));
      expect(res.map((r) => r.statusCode), res.map((r) => r.body).join('\n')).toEqual(
        sets.map(() => 200),
      );
      expect(sets).toContainEqual(await linkIds(app, agent.id));
    }

    await app.close();
  });

  it('a valid reorder still works', async () => {
    const app = await makeApp();
    const agent = await mkAgent(app, 'Reorder');
    const [s1, s2, s3] = [
      await mkSkill(workspaceId),
      await mkSkill(workspaceId),
      await mkSkill(workspaceId),
    ];
    await app.inject({
      method: 'POST',
      url: `/agents/${agent.id}/skills`,
      payload: { skill_ids: [s1.id, s2.id, s3.id] },
    });

    const res = await app.inject({
      method: 'POST',
      url: `/agents/${agent.id}/skills`,
      payload: { skill_ids: [s3.id, s1.id] },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual([
      { agent_id: agent.id, skill_id: s3.id, order: 0 },
      { agent_id: agent.id, skill_id: s1.id, order: 1 },
    ]);
    expect(await linkIds(app, agent.id)).toEqual([s3.id, s1.id]);

    // single link of a same-workspace skill appends at the end
    const link = await app.inject({
      method: 'POST',
      url: `/agents/${agent.id}/skills`,
      payload: { skill_id: s2.id },
    });
    expect(link.statusCode).toBe(200);
    expect(await linkIds(app, agent.id)).toEqual([s3.id, s1.id, s2.id]);

    await app.close();
  });
});
