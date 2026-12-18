/**
 * GET /repos/:id/pulls/:number — PR by number from the DB only. Needs Postgres
 * (Testcontainers); the GitHub client is a counting proxy whose calls must stay at zero.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockGitHubClient } from '../src/adapters/mocks.js';
import * as t from '../src/db/schema.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const config = () => loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);

/** A MockGitHubClient that records every method call made on it. */
function countingClient() {
  const calls: string[] = [];
  const inner = new MockGitHubClient();
  const client = new Proxy(inner, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver) as unknown;
      if (typeof value !== 'function') return value;
      return (...args: unknown[]) => {
        calls.push(String(prop));
        return (value as (...a: unknown[]) => unknown).apply(target, args);
      };
    },
  });
  return { client, calls };
}

d('GET /repos/:id/pulls/:number (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;
  let seq = 0;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    workspaceId = ws!.id;
  });
  afterAll(async () => {
    await pg?.stop();
  });

  async function insertRepoAndPr(ws: string, number: number) {
    const name = `lookup-${seq++}`;
    const [repo] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId: ws, owner: 'acme', name, fullName: `acme/${name}` })
      .returning();
    const [pr] = await pg.handle.db
      .insert(t.pullRequests)
      .values({
        workspaceId: ws,
        repoId: repo!.id,
        number,
        title: 'Add rate limiting',
        author: 'marisa.koch',
        branch: 'feat/rl',
        base: 'main',
        headSha: 'deadbeef',
        additions: 1,
        deletions: 0,
        filesCount: 1,
        status: 'open',
      })
      .returning();
    return { repo: repo!, pr: pr! };
  }

  it('returns the PR by number without calling GitHub', async () => {
    const { client, calls } = countingClient();
    const app = await buildApp({ config: config(), db: pg.handle.db, overrides: { github: client } });
    const { repo, pr } = await insertRepoAndPr(workspaceId, 7);

    const res = await app.inject({ method: 'GET', url: `/repos/${repo.id}/pulls/7` });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ id: pr.id, number: 7, head_sha: 'deadbeef', score: null });
    expect(calls).toHaveLength(0);
    await app.close();
  });

  it('unknown number, and a repo or PR from another workspace → 404, GitHub untouched', async () => {
    const { client, calls } = countingClient();
    const app = await buildApp({ config: config(), db: pg.handle.db, overrides: { github: client } });
    const { repo } = await insertRepoAndPr(workspaceId, 7);
    expect((await app.inject({ method: 'GET', url: `/repos/${repo.id}/pulls/8` })).statusCode).toBe(404);

    const [other] = await pg.handle.db.insert(t.workspaces).values({ name: `other-${seq++}` }).returning();
    const foreign = await insertRepoAndPr(other!.id, 7);
    const res = await app.inject({ method: 'GET', url: `/repos/${foreign.repo.id}/pulls/7` });
    expect(res.statusCode).toBe(404);
    expect(calls).toHaveLength(0);
    await app.close();
  });
});
