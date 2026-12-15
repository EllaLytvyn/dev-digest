import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { waitForPrRuns } from './helpers/runs.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockLLMProvider, MockEmbedder, MockGitClient, MockGitHubClient } from '../src/adapters/mocks.js';
import * as t from '../src/db/schema.js';
import { asc, eq } from 'drizzle-orm';
import type { Review } from '@devdigest/shared';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const config = () => loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);

/**
 * A unified diff touching src/config.ts (line 11 added) so grounding can keep a
 * finding on line 11 and drop one on line 999 / a non-existent file.
 */
const DIFF = `diff --git a/src/config.ts b/src/config.ts
--- a/src/config.ts
+++ b/src/config.ts
@@ -10,3 +10,4 @@
   port: 3000,
+  stripeKey: "sk_live_xxx",
   redisUrl: x,`;

/** A Review fixture: one valid finding (line 11), one hallucinated (line 999). */
const REVIEW_FIXTURE: Review = {
  verdict: 'request_changes',
  summary: 'Hardcoded Stripe secret introduced.',
  score: 42,
  findings: [
    {
      id: 'f-valid',
      severity: 'CRITICAL',
      category: 'security',
      title: 'Hardcoded Stripe secret key',
      file: 'src/config.ts',
      start_line: 11,
      end_line: 11,
      rationale: 'A live Stripe key is committed in source.',
      suggestion: 'Move the key to an environment variable.',
      confidence: 0.95,
      kind: 'finding',
    },
    {
      id: 'f-halluc',
      severity: 'WARNING',
      category: 'bug',
      title: 'Phantom finding on a line not in the diff',
      file: 'src/config.ts',
      start_line: 999,
      end_line: 999,
      rationale: 'This line does not exist in the diff.',
      confidence: 0.5,
      kind: 'finding',
    },
  ],
};

let repoSeq = 0;
async function setupRepoAndPr(db: PgFixture['handle']['db'], workspaceId: string) {
  const name = `payments-api-${repoSeq++}`;
  const [repo] = await db
    .insert(t.repos)
    .values({ workspaceId, owner: 'acme', name, fullName: `acme/${name}` })
    .returning();
  const [pr] = await db
    .insert(t.pullRequests)
    .values({
      workspaceId,
      repoId: repo!.id,
      number: 482,
      title: 'Add rate limiting',
      author: 'marisa.koch',
      branch: 'feat/rl',
      base: 'main',
      headSha: 'a1b2c3d4',
      additions: 1,
      deletions: 0,
      filesCount: 1,
      status: 'needs_review',
      body: 'Add rate limiting. Closes #471.',
    })
    .returning();
  // persist the patch so the reviewer can reconstruct a diff (MockGit also returns one)
  await db.insert(t.prFiles).values({
    prId: pr!.id,
    path: 'src/config.ts',
    additions: 1,
    deletions: 0,
    patch: '@@ -10,3 +10,4 @@\n   port: 3000,\n+  stripeKey: "sk_live_xxx",\n   redisUrl: x,',
  });
  return { repo: repo!, pr: pr! };
}

d('A2 reviews + agents (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    workspaceId = ws!.id;
  });
  afterAll(async () => {
    await pg?.stop();
  });

  function appWith(structured: unknown, provider: 'openai' | 'anthropic' = 'openai') {
    return buildApp({
      config: config(),
      db: pg.handle.db,
      overrides: {
        embedder: new MockEmbedder(),
        git: new MockGitClient({ diff: DIFF }),
        llm: {
          [provider]: new MockLLMProvider(provider, { structured }),
        },
      },
    });
  }

  it('agents CRUD', async () => {
    const app = await appWith(REVIEW_FIXTURE);

    const created = await app.inject({
      method: 'POST',
      url: '/agents',
      payload: {
        name: 'Test Reviewer',
        provider: 'openai',
        model: 'gpt-4.1',
        system_prompt: 'You are a reviewer.',
      },
    });
    expect(created.statusCode).toBe(201);
    const agent = created.json();
    expect(agent.version).toBe(1);

    const list = (await app.inject({ method: 'GET', url: '/agents' })).json();
    expect(list.some((a: { id: string }) => a.id === agent.id)).toBe(true);

    // a config change bumps version
    const updated = (
      await app.inject({
        method: 'PUT',
        url: `/agents/${agent.id}`,
        payload: { system_prompt: 'Updated prompt.' },
      })
    ).json();
    expect(updated.version).toBe(2);

    await app.close();
  });

  it('runs a review: map-reduce + grounding drops the hallucinated finding, keeps the valid one', async () => {
    const app = await appWith(REVIEW_FIXTURE);
    const { pr } = await setupRepoAndPr(pg.handle.db, workspaceId);

    const agent = (
      await app.inject({
        method: 'POST',
        url: '/agents',
        payload: { name: 'Sec', provider: 'openai', model: 'gpt-4.1', system_prompt: 'sec' },
      })
    ).json();

    const res = await app.inject({
      method: 'POST',
      url: `/pulls/${pr.id}/review`,
      payload: { agentId: agent.id },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.runs).toHaveLength(1);

    // runReview is fire-and-forget: wait for the background run, then read the
    // persisted reviews (the POST returns runIds, not the reviews themselves).
    await waitForPrRuns(pg.handle.db, pr.id, { expected: 1 });
    const reviews = (
      await app.inject({ method: 'GET', url: `/pulls/${pr.id}/reviews` })
    ).json();
    expect(reviews).toHaveLength(1);

    const review = reviews[0];
    expect(review.verdict).toBe('request_changes');
    // Score is derived from the GROUNDED findings, not the model's self-reported
    // 42: grounding keeps one CRITICAL (line 11) ⇒ 100 − 35 = 65.
    expect(review.score).toBe(65);
    // grounding kept only the valid finding (line 11), dropped the line-999 one
    expect(review.findings).toHaveLength(1);
    expect(review.findings[0].file).toBe('src/config.ts');
    expect(review.findings[0].start_line).toBe(11);

    // a run_traces document was written (single doc)
    const runId = body.runs[0].run_id;
    const trace = (await app.inject({ method: 'GET', url: `/runs/${runId}/trace` })).json();
    expect(trace.config.model).toBe('gpt-4.1');
    expect(trace.stats.grounding).toBe('1/2 passed');
    expect(trace.log.length).toBeGreaterThan(0);
    // no linked skills → no skills section in the prompt, no token count, and
    // no agent_run_skills rows (AC-S12)
    expect(trace.prompt_assembly.skills).toBeNull();
    expect(trace.prompt_assembly.skills_tokens).toBeNull();
    const runSkills = await pg.handle.db
      .select()
      .from(t.agentRunSkills)
      .where(eq(t.agentRunSkills.runId, runId));
    expect(runSkills).toHaveLength(0);

    // agent_runs row populated for A5 to aggregate
    const [run] = await pg.handle.db.select().from(t.agentRuns).where(eq(t.agentRuns.id, runId));
    expect(run!.status).toBe('done');
    expect(run!.findingsCount).toBe(1);
    expect(run!.grounding).toBe('1/2 passed');

    // M1 Run Cost Badge — the reviewer's costUsd (MockLLM: $0.001 per call) is
    // persisted once and surfaced identically on the row, the trace and the
    // PR run history.
    expect(run!.costUsd).toBeGreaterThan(0);
    expect(trace.stats.cost_usd).toBeCloseTo(run!.costUsd!, 10);
    const runs = (await app.inject({ method: 'GET', url: `/pulls/${pr.id}/runs` })).json();
    expect(runs[0].cost_usd).toBeCloseTo(run!.costUsd!, 10);

    await app.close();
  });

  it('M2 skills: linked + enabled skills reach the prompt in link order; disabled ones do not', async () => {
    const app = await appWith(REVIEW_FIXTURE);
    const { pr } = await setupRepoAndPr(pg.handle.db, workspaceId);
    const agent = (
      await app.inject({
        method: 'POST',
        url: '/agents',
        payload: { name: 'Tests', provider: 'openai', model: 'gpt-4.1', system_prompt: 'tests' },
      })
    ).json();

    const mk = async (name: string, enabled: boolean) => {
      const [row] = await pg.handle.db
        .insert(t.skills)
        .values({
          workspaceId,
          name,
          description: `Flag what ${name} covers.`,
          type: 'rubric',
          source: 'manual',
          body: `Rule body of ${name}.`,
          enabled,
        })
        .returning();
      return row!;
    };
    const a = await mk('alpha-skill', true);
    const b = await mk('bravo-skill', false);
    const c = await mk('charlie-skill', true);
    // A non-default version, to prove the run records the CURRENT skills.version.
    await pg.handle.db.update(t.skills).set({ version: 3 }).where(eq(t.skills.id, c.id));

    const linked = await app.inject({
      method: 'POST',
      url: `/agents/${agent.id}/skills`,
      payload: { skill_ids: [c.id, b.id, a.id] },
    });
    expect(linked.statusCode).toBe(200);

    const res = await app.inject({
      method: 'POST',
      url: `/pulls/${pr.id}/review`,
      payload: { agentId: agent.id },
    });
    expect(res.statusCode).toBe(200);
    await waitForPrRuns(pg.handle.db, pr.id, { expected: 1 });
    const runId = res.json().runs[0].run_id;
    // The run is marked done a moment before its trace is stored.
    const trace = await vi.waitFor(
      async () => {
        const traceRes = await app.inject({ method: 'GET', url: `/runs/${runId}/trace` });
        expect(traceRes.statusCode).toBe(200);
        return traceRes.json();
      },
      { timeout: 10_000, interval: 50 },
    );

    const skills: string = trace.prompt_assembly.skills;
    expect(skills).toContain('### charlie-skill\nFlag what charlie-skill covers.\n\nRule body of charlie-skill.');
    expect(skills.indexOf('### charlie-skill')).toBeLessThan(skills.indexOf('### alpha-skill'));
    expect(skills).not.toContain('bravo-skill');
    expect(trace.prompt_assembly.user).toContain('## Skills / rules');

    const log = trace.log.map((l: { msg: string }) => l.msg).join('\n');
    expect(log).toMatch(/Skills: 2 attached — charlie-skill, alpha-skill \(~\d+ tokens\)/);
    expect(log).toContain('Skills: 1 linked but disabled — not injected');
    expect(log).not.toContain('bravo-skill');

    // AC-S12 — the skills block's token count lands on the trace.
    expect(trace.prompt_assembly.skills_tokens).toBeGreaterThan(0);

    // AC-S7 — every LINKED skill is recorded (disabled bravo too, injected=false),
    // with its version at run time and its position in link order.
    const runSkills = await pg.handle.db
      .select()
      .from(t.agentRunSkills)
      .where(eq(t.agentRunSkills.runId, runId))
      .orderBy(asc(t.agentRunSkills.position));
    expect(
      runSkills.map((r) => ({ skillId: r.skillId, v: r.skillVersion, pos: r.position, injected: r.injected })),
    ).toEqual([
      { skillId: c.id, v: 3, pos: 0, injected: true },
      { skillId: b.id, v: b.version, pos: 1, injected: false },
      { skillId: a.id, v: a.version, pos: 2, injected: true },
    ]);

    await app.close();
  });

  it('M1 cost: PR list sums cost of done runs only; no priced runs → null', async () => {
    const app = await buildApp({
      config: config(),
      db: pg.handle.db,
      overrides: { embedder: new MockEmbedder(), github: new MockGitHubClient({ pulls: [] }) },
    });
    const { repo, pr } = await setupRepoAndPr(pg.handle.db, workspaceId);
    const [bare] = await pg.handle.db
      .insert(t.pullRequests)
      .values({
        workspaceId, repoId: repo.id, number: 483, title: 'No runs', author: 'a', branch: 'b',
        base: 'main', headSha: 'ffff', additions: 0, deletions: 0, filesCount: 0, status: 'needs_review',
      })
      .returning();
    const base = { workspaceId, prId: pr.id, provider: 'openrouter', model: 'm' };
    await pg.handle.db.insert(t.agentRuns).values([
      { ...base, status: 'done', costUsd: 0.0013 },
      { ...base, status: 'done', costUsd: 0.0014 },
      { ...base, status: 'done', costUsd: null }, // pre-M1 / unpriced → excluded
      { ...base, status: 'failed', costUsd: 0.5 }, // failed → excluded
      { ...base, prId: bare!.id, status: 'failed', costUsd: null },
    ]);

    const list = (await app.inject({ method: 'GET', url: `/repos/${repo.id}/pulls` })).json();
    const byNumber = new Map(list.map((p: { number: number }) => [p.number, p]));
    expect((byNumber.get(482) as { cost_usd: number }).cost_usd).toBeCloseTo(0.0027, 10);
    expect((byNumber.get(483) as { cost_usd: number | null }).cost_usd).toBeNull();

    // failed runs persist NULL cost, never 0
    const runs = (await app.inject({ method: 'GET', url: `/pulls/${bare!.id}/runs` })).json();
    expect(runs[0].cost_usd).toBeNull();

    await app.close();
  });

  it('dual-provider structured output: anthropic provider returns the same Review shape', async () => {
    const app = await appWith(REVIEW_FIXTURE, 'anthropic');
    const { pr } = await setupRepoAndPr(pg.handle.db, workspaceId);
    const agent = (
      await app.inject({
        method: 'POST',
        url: '/agents',
        payload: { name: 'Claude Rev', provider: 'anthropic', model: 'claude-x', system_prompt: 'rev' },
      })
    ).json();
    await app.inject({ method: 'POST', url: `/pulls/${pr.id}/review`, payload: { agentId: agent.id } });
    await waitForPrRuns(pg.handle.db, pr.id, { expected: 1 });
    const reviews = (
      await app.inject({ method: 'GET', url: `/pulls/${pr.id}/reviews` })
    ).json();
    expect(reviews[0].findings).toHaveLength(1);
    expect(reviews[0].model).toBe('claude-x');
    await app.close();
  });

  it('finding actions: accept, dismiss', async () => {
    const app = await appWith(REVIEW_FIXTURE);
    const { pr } = await setupRepoAndPr(pg.handle.db, workspaceId);
    const agent = (
      await app.inject({
        method: 'POST',
        url: '/agents',
        payload: { name: 'ActAgent', provider: 'openai', model: 'gpt-4.1', system_prompt: 's' },
      })
    ).json();
    await app.inject({ method: 'POST', url: `/pulls/${pr.id}/review`, payload: { agentId: agent.id } });
    await waitForPrRuns(pg.handle.db, pr.id, { expected: 1 });
    const reviews = (
      await app.inject({ method: 'GET', url: `/pulls/${pr.id}/reviews` })
    ).json();
    const findingId = reviews[0].findings[0].id;

    const accepted = (
      await app.inject({ method: 'POST', url: `/findings/${findingId}/accept` })
    ).json();
    expect(accepted.finding.accepted_at).not.toBeNull();

    const dismissed = (
      await app.inject({ method: 'POST', url: `/findings/${findingId}/dismiss` })
    ).json();
    expect(dismissed.finding.dismissed_at).not.toBeNull();
    expect(dismissed.finding.accepted_at).toBeNull();

    await app.close();
  });

  it('SSE: /runs/:id/events streams events and completes', async () => {
    const app = await appWith(REVIEW_FIXTURE);
    const { pr } = await setupRepoAndPr(pg.handle.db, workspaceId);
    const agent = (
      await app.inject({
        method: 'POST',
        url: '/agents',
        payload: { name: 'SseAgent', provider: 'openai', model: 'gpt-4.1', system_prompt: 's' },
      })
    ).json();
    // The run is synchronous; events are buffered on the bus. Subscribing after
    // the run still replays the buffer (replay-first semantics), then completes.
    const body = (
      await app.inject({ method: 'POST', url: `/pulls/${pr.id}/review`, payload: { agentId: agent.id } })
    ).json();
    const runId = body.runs[0].run_id;

    const sse = await app.inject({ method: 'GET', url: `/runs/${runId}/events` });
    expect(sse.statusCode).toBe(200);
    expect(sse.headers['content-type']).toContain('text/event-stream');
    // The replay buffer should contain our log lines as SSE `data:` frames.
    expect(sse.payload).toContain('Starting review');
    expect(sse.payload).toContain('Citation grounding');
    await app.close();
  });

  it('run all enabled agents reviews with each enabled agent', async () => {
    const app = await appWith(REVIEW_FIXTURE);
    const { pr } = await setupRepoAndPr(pg.handle.db, workspaceId);
    const body = (
      await app.inject({ method: 'POST', url: `/pulls/${pr.id}/review`, payload: { all: true } })
    ).json();
    // seed has 2 enabled agents; we may have created more above in this PR's ws.
    expect(body.runs.length).toBeGreaterThanOrEqual(2);
    await app.close();
  });

  // Prompt-assembly records reach the run's Live Log (RunBus buffer → SSE) as
  // metadata only. runBus retains the buffer for minutes after completion, so it
  // is read right after waitForPrRuns.
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const promptEvents = (app: Awaited<ReturnType<typeof appWith>>, runId: string) =>
    app.container.runBus
      .buffer(runId)
      .map((e) => e.data as Record<string, unknown> | undefined)
      .filter((d): d is Record<string, unknown> => d?.event === 'prompt_assembly');

  it('prompt assembly is logged without content', async () => {
    const app = await appWith(REVIEW_FIXTURE);
    const { pr } = await setupRepoAndPr(pg.handle.db, workspaceId);
    const agent = (
      await app.inject({
        method: 'POST',
        url: '/agents',
        payload: { name: 'PromptLog', provider: 'openai', model: 'gpt-4.1', system_prompt: 'sec' },
      })
    ).json();
    const body = (
      await app.inject({ method: 'POST', url: `/pulls/${pr.id}/review`, payload: { agentId: agent.id } })
    ).json();
    await waitForPrRuns(pg.handle.db, pr.id, { expected: 1 });

    const runId = body.runs[0].run_id;
    const events = promptEvents(app, runId).filter((d) => d.component === 'review');
    expect(events).toHaveLength(1);
    const data = events[0]!;
    expect(data.runId).toBe(runId);
    expect(String(data.correlationId)).toMatch(UUID);
    expect(data.model).toBe('gpt-4.1');
    const names = (data.sections as { name: string }[]).map((s) => s.name);
    expect(names).toContain('system');
    expect(names).toContain('diff');
    // no content, no verbose-only fields (verbose is off in the test env)
    const json = JSON.stringify(data);
    expect(json).not.toContain('sk_live_xxx');
    expect(json).not.toContain('stripeKey');
    expect(json).not.toContain('Closes #471');
    expect(json).not.toContain('fingerprint');
    await app.close();
  });

  it('one correlation id per click', async () => {
    // `all: true` = one click fanning out to every enabled (seeded) agent, which may use
    // either provider — mock both so every run reaches the LLM and logs its prompt.
    const app = await buildApp({
      config: config(),
      db: pg.handle.db,
      overrides: {
        embedder: new MockEmbedder(),
        git: new MockGitClient({ diff: DIFF }),
        llm: {
          openai: new MockLLMProvider('openai', { structured: REVIEW_FIXTURE }),
          anthropic: new MockLLMProvider('anthropic', { structured: REVIEW_FIXTURE }),
          openrouter: new MockLLMProvider('openrouter', { structured: REVIEW_FIXTURE }),
        },
      },
    });
    const { pr } = await setupRepoAndPr(pg.handle.db, workspaceId);
    const res = (
      await app.inject({ method: 'POST', url: `/pulls/${pr.id}/review`, payload: { all: true } })
    ).json();
    const runIds: string[] = res.runs.map((r: { run_id: string }) => r.run_id);
    expect(runIds.length).toBeGreaterThanOrEqual(2);
    // No `expected`: the PR may carry terminal runs from earlier cases; wait for ALL rows to settle.
    await waitForPrRuns(pg.handle.db, pr.id);

    const events = runIds.flatMap((id) => promptEvents(app, id).filter((d) => d.component === 'review'));
    expect(events.length).toBeGreaterThanOrEqual(2);
    expect(new Set(events.map((d) => d.correlationId)).size).toBe(1);
    expect(new Set(events.map((d) => d.runId)).size).toBe(events.length);
    await app.close();
  });
});
