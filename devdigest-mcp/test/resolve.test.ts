import { describe, expect, it } from 'vitest';
import { ToolError } from '../src/errors.js';
import { createApiClient } from '../src/http/client.js';
import { resolveAgent, resolvePull, resolveRepo, resolveReviewedRepo } from '../src/http/resolve.js';
import { agent, fakeFetch, prMeta, repo, runSummary, type FakeRoutes } from './helpers/fake-api.js';

const config = { apiUrl: 'http://127.0.0.1:3001' };

function setup(routes: FakeRoutes) {
  const fake = fakeFetch(routes);
  return { api: createApiClient(config, fake.fetch), fake };
}

async function message(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (err) {
    expect(err).toBeInstanceOf(ToolError);
    return (err as ToolError).message;
  }
  throw new Error('expected a ToolError');
}

describe('resolveRepo', () => {
  const repos = [
    repo({ id: 'r1', full_name: 'acme/shop', name: 'shop', owner: 'acme' }),
    repo({ id: 'r2', full_name: 'acme/blog', name: 'blog', owner: 'acme' }),
    repo({ id: 'r3', full_name: 'zed/shop', name: 'shop', owner: 'zed' }),
  ];

  it('matches full_name without case, then a unique short name', async () => {
    const { api } = setup({ 'GET /repos': { json: repos } });
    expect((await resolveRepo(api, ' ACME/Shop ')).id).toBe('r1');
    expect((await resolveRepo(api, 'Blog')).id).toBe('r2');
  });

  it('asks for owner/name when the short name is ambiguous', async () => {
    const { api } = setup({ 'GET /repos': { json: repos } });
    expect(await message(resolveRepo(api, 'shop'))).toBe(
      'Several repositories are named "shop": acme/shop, zed/shop. Pass owner/name.',
    );
  });

  it('lists what exists when nothing matches', async () => {
    const { api } = setup({ 'GET /repos': { json: repos } });
    expect(await message(resolveRepo(api, 'nope'))).toBe(
      'Repository "nope" is not in DevDigest. Available: acme/shop, acme/blog, zed/shop. Add it in the web app.',
    );
  });
});

describe('resolveReviewedRepo', () => {
  const repos = [repo(), repo({ id: 'repo-2', name: 'blog', full_name: 'acme/blog' })];
  /** `stored`: repo id → PR id; `reviewed`: PR ids with runs. */
  const fake = (stored: Record<string, string>, reviewed: string[] = []) => ({
    listRepos: async () => repos,
    findPull: async (repoId: string) => (stored[repoId] ? prMeta({ id: stored[repoId] }) : null),
    listRuns: async (prId: string) => (reviewed.includes(prId) ? [runSummary()] : []),
  });

  it('takes the only repository that stores the PR', async () => {
    expect((await resolveReviewedRepo(fake({ 'repo-2': 'b' }), 7)).full_name).toBe('acme/blog');
  });

  it('prefers the one with review runs when the number repeats', async () => {
    expect((await resolveReviewedRepo(fake({ 'repo-1': 'a', 'repo-2': 'b' }, ['b']), 7)).full_name).toBe('acme/blog');
  });

  it('asks for repo when it is ambiguous or unknown', async () => {
    const both = { 'repo-1': 'a', 'repo-2': 'b' };
    await expect(resolveReviewedRepo(fake(both, ['a', 'b']), 7)).rejects.toThrow('several repositories: acme/shop, acme/blog. Pass repo.');
    await expect(resolveReviewedRepo(fake(both), 7)).rejects.toThrow('Pass repo.');
    await expect(resolveReviewedRepo(fake({}), 7)).rejects.toThrow('PR 7 is not stored in DevDigest. Pass repo as owner/name');
  });
});

describe('resolvePull', () => {
  const target = { id: 'r1', full_name: 'acme/shop' };

  it('uses the DB lookup alone when the PR is stored', async () => {
    const { api, fake } = setup({ 'GET /repos/r1/pulls/7': { json: prMeta() } });
    expect((await resolvePull(api, target, 7)).id).toBe('pr-1');
    expect(fake.calls.map((c) => c.path)).toEqual(['/repos/r1/pulls/7']);
  });

  it('falls back to exactly one list call against an API without the new route', async () => {
    const { api, fake } = setup({
      'GET /repos/r1/pulls/7': { status: 404, json: { message: 'Route not found' } },
      'GET /repos/r1/pulls': { json: [prMeta({ id: 'pr-9', number: 9 }), prMeta()] },
    });
    expect((await resolvePull(api, target, 7)).id).toBe('pr-1');
    expect(fake.callsTo('GET /repos/r1/pulls')).toHaveLength(1);
  });

  it('names up to five open PRs when the number is unknown', async () => {
    const pulls = [1, 2, 3, 4, 5, 6, 7].map((n) =>
      prMeta({ id: `p${n}`, number: n, status: n === 2 ? 'merged' : 'open' }),
    );
    const { api } = setup({
      'GET /repos/r1/pulls/99': { status: 404, json: {} },
      'GET /repos/r1/pulls': { json: pulls },
    });
    expect(await message(resolvePull(api, target, 99))).toBe(
      'PR 99 is not in DevDigest for acme/shop. Open PRs: 1, 3, 4, 5, 6. GitHub sync covers the 50 most recently updated PRs.',
    );
  });
});

describe('resolveAgent', () => {
  const agents = [
    agent({ id: 'a1', name: 'Security' }),
    agent({ id: 'a2', name: 'Style' }),
    agent({ id: 'a3', name: 'style ' }),
  ];

  it('takes an exact id before a name, then a name without case', async () => {
    const { api } = setup({ 'GET /agents': { json: agents } });
    expect((await resolveAgent(api, 'a2')).id).toBe('a2');
    expect((await resolveAgent(api, ' security')).id).toBe('a1');
  });

  it('lists the ids when a name is ambiguous', async () => {
    const { api } = setup({ 'GET /agents': { json: agents } });
    expect(await message(resolveAgent(api, 'STYLE'))).toBe('Several agents are named "STYLE": a2, a3. Pass the id.');
  });

  it('lists the names when nothing matches', async () => {
    const { api } = setup({ 'GET /agents': { json: agents } });
    expect(await message(resolveAgent(api, 'x'))).toBe(
      'Agent "x" not found. Available: Security, Style, style . Call list_agents for ids.',
    );
  });
});
