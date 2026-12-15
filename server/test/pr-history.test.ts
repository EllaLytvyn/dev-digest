import { describe, it, expect, vi } from 'vitest';
import { OctokitPrHistoryReader } from '../src/adapters/github/pr-history.js';
import { MockPrHistoryReader } from '../src/adapters/mocks.js';
import { pickPaths, toPrHistory } from '../src/modules/pr-history/helpers.js';
import { PrHistoryService } from '../src/modules/pr-history/service.js';
import type { TouchingPr } from '../src/adapters/github/pr-history.js';

const repo = { owner: 'acme', name: 'app' };
const pr = (n: number, over: Record<string, unknown> = {}) => ({
  number: n,
  title: `PR ${n}`,
  mergedAt: '2026-01-01T00:00:00Z',
  author: { login: 'bob' },
  repository: { nameWithOwner: 'acme/app' },
  ...over,
});
const commit = (...prs: unknown[]) => ({ associatedPullRequests: { nodes: prs } });

describe('OctokitPrHistoryReader', () => {
  it('uses one graphql call, keeps paths in variables, drops unmerged and fork PRs', async () => {
    const evil = 'a") { x } #.ts';
    const graphql = vi.fn().mockResolvedValue({
      repository: {
        nameWithOwner: 'acme/app',
        ref: {
          target: {
            f0: { nodes: [commit(pr(1), pr(2, { mergedAt: null }), pr(3, { repository: { nameWithOwner: 'fork/app' } }))] },
            f1: { nodes: [commit(pr(4, { author: null }))] },
            f2: { nodes: [] },
          },
        },
      },
    });
    const reader = new OctokitPrHistoryReader('t', graphql);
    const rows = await reader.mergedPrsTouching(repo, {
      baseBranch: 'main',
      paths: [evil, 'b.ts', 'c.ts'],
      commitsPerFile: 10,
    });
    expect(graphql).toHaveBeenCalledTimes(1);
    const [query, vars] = graphql.mock.calls[0]!;
    expect(vars.p0).toBe(evil);
    expect(vars.ref).toBe('refs/heads/main');
    expect(query).not.toContain(evil);
    expect(rows.map((r) => [r.path, r.number, r.author])).toEqual([
      [evil, 1, 'bob'],
      ['b.ts', 4, 'ghost'],
    ]);
  });

  it('returns [] for a missing ref and for no paths (no request)', async () => {
    const graphql = vi.fn().mockResolvedValue({ repository: { nameWithOwner: 'acme/app', ref: null } });
    const reader = new OctokitPrHistoryReader('t', graphql);
    expect(await reader.mergedPrsTouching(repo, { baseBranch: 'x', paths: ['a'], commitsPerFile: 1 })).toEqual([]);
    graphql.mockClear();
    expect(await reader.mergedPrsTouching(repo, { baseBranch: 'x', paths: [], commitsPerFile: 1 })).toEqual([]);
    expect(graphql).not.toHaveBeenCalled();
  });
});

describe('pr-history helpers', () => {
  const row = (path: string, number: number, mergedAt: string): TouchingPr => ({
    path,
    number,
    title: `t${number}`,
    author: 'a',
    mergedAt,
  });

  it('groups by PR, dedupes files, excludes the PR itself, orders newest first, limits', () => {
    const rows = [
      row('a', 1, '2026-01-01T00:00:00Z'),
      row('b', 1, '2026-01-01T00:00:00Z'),
      row('a', 1, '2026-01-01T00:00:00Z'),
      row('a', 2, '2026-02-01T00:00:00Z'),
      row('a', 9, '2026-03-01T00:00:00Z'),
    ];
    const { history } = toPrHistory(rows, { excludeNumber: 9, limit: 10 });
    expect(history.map((h) => h.pr_number)).toEqual([2, 1]);
    expect(history[1]).toMatchObject({ files_overlap: ['a', 'b'], notes: '' });

    const many = Array.from({ length: 15 }, (_, i) => row('a', i + 1, `2026-01-${String(i + 1).padStart(2, '0')}T00:00:00Z`));
    expect(toPrHistory(many, { excludeNumber: 0, limit: 10 }).history).toHaveLength(10);
  });

  it('picks the biggest files, ties by path', () => {
    const files = [
      { path: 'b', additions: 1, deletions: 1 },
      { path: 'a', additions: 1, deletions: 1 },
      { path: 'c', additions: 9, deletions: 0 },
    ];
    expect(pickPaths(files, 2)).toEqual(['a', 'b']);
  });

  it('prefers a small modified file over a big added one', () => {
    const files = [
      { path: 'added.ts', additions: 500, deletions: 0 },
      { path: 'modified.ts', additions: 1, deletions: 1 },
    ];
    expect(pickPaths(files, 1)).toEqual(['modified.ts']);
  });
});

describe('PrHistoryService', () => {
  const pull = { id: 'p', repoId: 'r', number: 5, base: 'main' };
  const mk = (files: { path: string; additions: number; deletions: number }[], reader: () => Promise<never> | Promise<MockPrHistoryReader>) =>
    new PrHistoryService({
      repo: {
        getPull: async (_w, id) => (id === 'p' ? pull : undefined),
        getPrFiles: async () => files,
        getRepo: async () => repo,
      },
      reader: reader as never,
    });

  it('passes the 10 biggest of 30 files; empty PR skips GitHub; foreign PR is 404', async () => {
    const mock = new MockPrHistoryReader();
    const files = Array.from({ length: 30 }, (_, i) => ({ path: `f${i}`, additions: i, deletions: 0 }));
    await mk(files, async () => mock).get('w', 'p');
    expect(mock.calls[0]!.q.paths).toHaveLength(10);
    expect(mock.calls[0]!.q.paths[0]).toBe('f29');

    const reader = vi.fn();
    expect(await mk([], reader as never).get('w', 'p')).toEqual({ history: [] });
    expect(reader).not.toHaveBeenCalled();
    await expect(mk(files, async () => mock).get('w', 'zzz')).rejects.toMatchObject({ statusCode: 404 });
  });

  it('maps a reader failure to 502 without the original text, one warn', async () => {
    const warn = vi.fn();
    const failing = async () => {
      throw Object.assign(new Error('secret-token-xyz'), { status: 403 });
    };
    const err = await mk([{ path: 'a', additions: 1, deletions: 0 }], failing as never)
      .get('w', 'p', { warn })
      .catch((e: unknown) => e as { statusCode: number; message: string });
    expect(err).toMatchObject({ statusCode: 502 });
    expect(JSON.stringify(err)).not.toContain('secret-token-xyz');
    expect((err as Error).message).not.toContain('secret-token-xyz');
    expect(warn).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(warn.mock.calls)).not.toContain('secret-token-xyz');
  });
});
