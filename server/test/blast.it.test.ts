import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockEmbedder, MockGitClient } from '../src/adapters/mocks.js';
import * as t from '../src/db/schema.js';
import { eq } from 'drizzle-orm';
import { PrBlast } from '@devdigest/shared';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

d('GET /pulls/:id/blast (Testcontainers pg)', () => {
  let pg: PgFixture;
  let prId: string;
  let repoId: string;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [pr] = await pg.handle.db.select().from(t.pullRequests).where(eq(t.pullRequests.number, 482));
    prId = pr!.id;
    repoId = pr!.repoId;
  });
  afterAll(async () => {
    await pg?.stop();
  });

  const app = () =>
    buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv),
      db: pg.handle.db,
      overrides: { embedder: new MockEmbedder(), git: new MockGitClient({ diff: '' }) },
    });

  it('no index-state row: 200, no_data, empty lists', async () => {
    const res = await (await app()).inject({ method: 'GET', url: `/pulls/${prId}/blast` });
    expect(res.statusCode).toBe(200);
    const body = PrBlast.parse(res.json());
    expect(body).toMatchObject({ degraded: true, reason: 'no_data', downstream: [], changed_symbols: [] });
  });

  it('partial index: 200 with callers, degraded index_partial, valid PrBlast', async () => {
    const db = pg.handle.db;
    await db.insert(t.repoIndexState).values({
      repoId,
      lastIndexedSha: 'deadbeef',
      indexerVersion: 2,
      status: 'partial',
    });
    await db.insert(t.symbols).values({
      repoId,
      path: 'src/config.ts',
      name: 'loadConfig',
      kind: 'function',
      line: 1,
      endLine: 10,
      exported: true,
    });
    await db.insert(t.references).values({
      repoId,
      fromPath: 'src/server.ts',
      toSymbol: 'loadConfig',
      line: 7,
      declFile: 'src/config.ts',
    });
    await db.insert(t.fileRank).values({
      repoId,
      filePath: 'src/server.ts',
      pagerank: 0.5,
      hotness: 0,
      rank: 0.5,
      percentile: 90,
    });
    await db.insert(t.fileFacts).values({
      repoId,
      filePath: 'src/server.ts',
      endpoints: ['GET /health'],
      crons: [],
    });

    const res = await (await app()).inject({ method: 'GET', url: `/pulls/${prId}/blast` });
    expect(res.statusCode).toBe(200);
    const body = PrBlast.parse(res.json());
    expect(body).toMatchObject({ degraded: true, reason: 'index_partial', indexed_sha: 'deadbeef' });
    expect(body.downstream[0]).toMatchObject({ symbol: 'loadConfig', callers_total: 1 });
    expect(body.file_facts).toEqual([{ file: 'src/server.ts', endpoints: ['GET /health'], crons: [] }]);
  });

  it('returns 404 for an unknown PR', async () => {
    const res = await (await app()).inject({
      method: 'GET',
      url: '/pulls/00000000-0000-4000-8000-000000000000/blast',
    });
    expect(res.statusCode).toBe(404);
  });
});
