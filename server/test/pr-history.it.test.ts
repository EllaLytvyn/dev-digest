/** GET /pulls/:id/history — needs Postgres (Testcontainers). */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { PrHistory } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockPrHistoryReader, MockSecretsProvider } from '../src/adapters/mocks.js';
import * as t from '../src/db/schema.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;
const config = () => loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);

d('GET /pulls/:id/history (Testcontainers pg)', () => {
  let pg: PgFixture;
  let prId: string;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    const [repo] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId: ws!.id, owner: 'acme', name: 'hist', fullName: 'acme/hist' })
      .returning();
    const [pr] = await pg.handle.db
      .insert(t.pullRequests)
      .values({
        workspaceId: ws!.id,
        repoId: repo!.id,
        number: 11,
        title: 'Change',
        author: 'a',
        branch: 'feat/x',
        base: 'main',
        headSha: 'abc',
        additions: 1,
        deletions: 0,
        filesCount: 1,
        status: 'open',
      })
      .returning();
    prId = pr!.id;
    await pg.handle.db.insert(t.prFiles).values({ prId, path: 'src/a.ts', additions: 1, deletions: 0, patch: '@@' });
  });
  afterAll(async () => {
    await pg?.stop();
  });

  it('returns a valid PrHistory from the reader', async () => {
    const reader = new MockPrHistoryReader([
      { path: 'src/a.ts', number: 3, title: 'Earlier', author: 'bob', mergedAt: '2026-01-02T00:00:00Z' },
      { path: 'src/a.ts', number: 11, title: 'self', author: 'a', mergedAt: '2026-01-03T00:00:00Z' },
    ]);
    const app = await buildApp({ config: config(), db: pg.handle.db, overrides: { prHistory: reader } });
    const res = await app.inject({ method: 'GET', url: `/pulls/${prId}/history` });
    expect(res.statusCode).toBe(200);
    const body = PrHistory.parse(res.json());
    expect(body.history.map((h) => h.pr_number)).toEqual([3]);
    await app.close();
  });

  it('without a token → config_error, while blast of the same PR is 200', async () => {
    const app = await buildApp({
      config: config(),
      db: pg.handle.db,
      overrides: { secrets: new MockSecretsProvider({}) },
    });
    const res = await app.inject({ method: 'GET', url: `/pulls/${prId}/history` });
    expect(res.json().error.code).toBe('config_error');
    expect((await app.inject({ method: 'GET', url: `/pulls/${prId}/blast` })).statusCode).toBe(200);
    await app.close();
  });

  it('unknown uuid → 404', async () => {
    const app = await buildApp({ config: config(), db: pg.handle.db, overrides: { prHistory: new MockPrHistoryReader() } });
    const res = await app.inject({ method: 'GET', url: '/pulls/00000000-0000-4000-8000-000000000000/history' });
    expect(res.statusCode).toBe(404);
    await app.close();
  });
});
