/**
 * PullsService — the single PR-sync path shared by GET /repos/:id/pulls and
 * POST /repos/:id/poll, plus the local-first fallbacks. Hermetic: in-memory
 * repository stub + MockGitHubClient.
 */
import { describe, it, expect } from 'vitest';
import type { PrDetail, PrMeta } from '@devdigest/shared';
import { MockGitHubClient } from '../src/adapters/mocks.js';
import { PullsService } from '../src/modules/pulls/service.js';
import type { PullRow, PullsRepository, RepoRow } from '../src/modules/pulls/repository.js';
import { DIFF_STATS_BACKFILL_LIMIT } from '../src/modules/pulls/constants.js';
import { NotFoundError } from '../src/platform/errors.js';

const WS = 'ws-1';
const REPO: RepoRow = { id: 'repo-1', workspaceId: WS, owner: 'acme', name: 'api' } as RepoRow;

function pullRow(n: number, overrides: Partial<PullRow> = {}): PullRow {
  return {
    id: `pr-${n}`,
    workspaceId: WS,
    repoId: REPO.id,
    number: n,
    title: `PR ${n}`,
    author: 'dev',
    branch: 'feat',
    base: 'main',
    headSha: 'sha',
    additions: 1,
    deletions: 1,
    filesCount: 1,
    status: 'open',
    body: 'persisted body',
    openedAt: null,
    updatedAt: null,
    lastReviewedSha: null,
    ...overrides,
  } as PullRow;
}

function makeRepo(rows: PullRow[] = []) {
  const upserts: { pr: PrMeta }[] = [];
  const statUpdates: string[] = [];
  const polled: string[] = [];
  const details: { prId: string; detail: PrDetail }[] = [];
  const stub = {
    getRepo: async (ws: string, id: string) => (ws === WS && id === REPO.id ? REPO : undefined),
    getRepoById: async (id: string) => (id === REPO.id ? REPO : undefined),
    getPullByNumber: async (ws: string, repoId: string, n: number) =>
      rows.find((r) => r.workspaceId === ws && r.repoId === repoId && r.number === n),
    getPull: async (_ws: string, id: string) => rows.find((r) => r.id === id),
    listByRepo: async () => rows,
    upsertFromList: async (_ws: string, _repoId: string, pr: PrMeta) => {
      upserts.push({ pr });
    },
    updateDiffStats: async (prId: string) => {
      statUpdates.push(prId);
    },
    touchPolled: async (repoId: string) => {
      polled.push(repoId);
    },
    latestReviewScores: async () => new Map([['pr-1', 87]]),
    settledCostByPr: async () => new Map([['pr-1', 0.0123]]),
    listFiles: async () => [{ prId: 'pr-1', path: 'a.ts', additions: 1, deletions: 0, patch: null }],
    listCommits: async () => [],
    replaceDetail: async (prId: string, detail: PrDetail) => {
      details.push({ prId, detail });
    },
  };
  return { repo: stub as unknown as PullsRepository, upserts, statUpdates, polled, details };
}

const silentLog = { warn: () => {} };
const offline = () => Promise.reject(new Error('no GitHub token'));

describe('PullsService', () => {
  it('poll syncs through the shared upsert (incl. opened_at) and stamps last_polled_at', async () => {
    const r = makeRepo();
    const gh = new MockGitHubClient();
    const svc = new PullsService({ repo: r.repo, github: async () => gh, log: silentLog });

    const res = await svc.poll(WS, REPO.id);

    expect(res).toEqual({ synced: 1, reviewTriggered: false });
    expect(r.upserts.map((u) => u.pr.opened_at)).toEqual(['2026-06-01T00:00:00Z']);
    expect(r.polled).toEqual([REPO.id]);
  });

  it('listForRepo serves persisted PRs with score and cost when GitHub is unavailable', async () => {
    const r = makeRepo([pullRow(1)]);
    const svc = new PullsService({ repo: r.repo, github: offline, log: silentLog });

    const list = await svc.listForRepo(WS, REPO.id);

    expect(r.upserts).toHaveLength(0);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: 'pr-1', number: 1, score: 87, cost_usd: 0.0123 });
  });

  it('listForRepo backfills zeroed diff stats, at most DIFF_STATS_BACKFILL_LIMIT per call', async () => {
    const zeroed = Array.from({ length: DIFF_STATS_BACKFILL_LIMIT + 3 }, (_, i) =>
      pullRow(i + 1, { additions: 0, deletions: 0, filesCount: 0 }),
    );
    const r = makeRepo(zeroed);
    const svc = new PullsService({
      repo: r.repo,
      github: async () => new MockGitHubClient({ pulls: [] }),
      log: silentLog,
    });

    const list = await svc.listForRepo(WS, REPO.id);

    expect(r.statUpdates).toHaveLength(DIFF_STATS_BACKFILL_LIMIT);
    expect(list.filter((p) => p.additions === 247)).toHaveLength(DIFF_STATS_BACKFILL_LIMIT);
  });

  it('getDetail persists a fresh GitHub fetch, and falls back to persisted rows offline', async () => {
    const online = makeRepo([pullRow(1)]);
    const fresh = await new PullsService({
      repo: online.repo,
      github: async () => new MockGitHubClient(),
      log: silentLog,
    }).getDetail(WS, 'pr-1');
    expect(fresh.id).toBe('pr-1');
    expect(online.details.map((d) => d.prId)).toEqual(['pr-1']);

    const off = makeRepo([pullRow(1)]);
    const persisted = await new PullsService({ repo: off.repo, github: offline, log: silentLog }).getDetail(
      WS,
      'pr-1',
    );
    expect(off.details).toHaveLength(0);
    expect(persisted).toMatchObject({ id: 'pr-1', body: 'persisted body', files: [{ path: 'a.ts' }] });
  });

  it('unknown repo / PR → NotFoundError', async () => {
    const svc = new PullsService({ repo: makeRepo().repo, github: offline, log: silentLog });
    await expect(svc.listForRepo(WS, 'nope')).rejects.toBeInstanceOf(NotFoundError);
    await expect(svc.getDetail(WS, 'nope')).rejects.toBeInstanceOf(NotFoundError);
  });

  it('getByNumber returns the PR with score and cost and never calls GitHub', async () => {
    const r = makeRepo([pullRow(1)]);
    let clientRequests = 0;
    const svc = new PullsService({
      repo: r.repo,
      github: async () => {
        clientRequests++;
        return new MockGitHubClient();
      },
      log: silentLog,
    });

    const meta = await svc.getByNumber(WS, REPO.id, 1);

    expect(meta).toMatchObject({ id: 'pr-1', number: 1, score: 87, cost_usd: 0.0123 });
    expect(clientRequests).toBe(0);
  });

  it('getByNumber: unknown PR number or repo → NotFoundError', async () => {
    const svc = new PullsService({ repo: makeRepo([pullRow(1)]).repo, github: offline, log: silentLog });
    await expect(svc.getByNumber(WS, REPO.id, 99)).rejects.toBeInstanceOf(NotFoundError);
    await expect(svc.getByNumber(WS, 'nope', 1)).rejects.toBeInstanceOf(NotFoundError);
  });
});
