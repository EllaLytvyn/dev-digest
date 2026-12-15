import { Agent, Repo } from '@devdigest/shared';
import { describe, expect, it } from 'vitest';
import { ApiError } from '../src/errors.js';
import { createApiClient } from '../src/http/client.js';
import { agent, fakeFetch, prMeta, repo, reviewRecord, type FakeRoutes } from './helpers/fake-api.js';

const config = { apiUrl: 'http://127.0.0.1:3001' };

function clientFor(routes: FakeRoutes) {
  const fake = fakeFetch(routes);
  return { api: createApiClient(config, fake.fetch), fake };
}

async function failure(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise;
  } catch (err) {
    expect(err).toBeInstanceOf(ApiError);
    return err as ApiError;
  }
  throw new Error('expected the call to fail');
}

describe('shared contracts under vitest (assumption A7)', () => {
  it('resolves Zod 3 for the shared schemas', () => {
    // Zod 4 schemas carry `_zod`; Zod 3 ones carry `_def.typeName`.
    expect((Repo as unknown as { _def: { typeName: string } })._def.typeName).toBe('ZodObject');
    expect('_zod' in Repo).toBe(false);
    expect(Agent.parse(agent()).strategy).toBe('single-pass');
  });
});

describe('createApiClient: success', () => {
  it('lists agents without system_prompt', async () => {
    const { api } = clientFor({ 'GET /agents': { json: [agent({ system_prompt: 'SECRET' })] } });
    const agents = await api.listAgents();
    expect(agents).toEqual([
      { id: 'agent-1', name: 'Security', description: 'Looks for security problems.', model: 'some/model', enabled: true },
    ]);
    expect(JSON.stringify(agents)).not.toContain('SECRET');
  });

  it('sends no Origin, encodes ids and returns null for a missing PR', async () => {
    const { api, fake } = clientFor({
      'GET /repos/a%2Fb/pulls/7': { json: prMeta() },
      'GET /repos/r1/pulls/8': { status: 404, text: '{"message":"Route not found"}' },
      'GET /repos/r1/pulls/9': {
        status: 404,
        json: { error: { code: 'not_found', message: 'Pull request not found' } },
      },
    });
    expect((await api.findPull('a/b', 7))?.number).toBe(7);
    expect(await api.findPull('r1', 8)).toBeNull();
    expect(await api.findPull('r1', 9)).toBeNull();
    for (const call of fake.calls) {
      expect(call.headers.origin).toBeUndefined();
      expect(call.headers.accept).toBe('application/json');
    }
  });

  it('posts the agent id once and keeps only runs', async () => {
    const { api, fake } = clientFor({
      'POST /pulls/pr-1/review': {
        json: { pr_id: 'pr-1', runs: [{ run_id: 'run-1', agent_id: 'agent-1', agent_name: 'Security' }], reviews: [reviewRecord()] },
      },
    });
    const res = await api.triggerReview('pr-1', 'agent-1');
    expect(res).toEqual({ runs: [{ run_id: 'run-1', agent_id: 'agent-1', agent_name: 'Security' }] });
    expect(fake.calls).toHaveLength(1);
    expect(fake.calls[0]?.body).toEqual({ agentId: 'agent-1' });
    expect(fake.calls[0]?.headers['content-type']).toBe('application/json');
  });

  it('lists repos', async () => {
    const { api } = clientFor({ 'GET /repos': { json: [repo()] } });
    expect((await api.listRepos())[0]?.full_name).toBe('acme/shop');
  });
});

describe('createApiClient: errors', () => {
  it('offline: ECONNREFUSED, also nested in an AggregateError', async () => {
    const refused = Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('x'), { code: 'ECONNREFUSED' }) });
    const aggregate = Object.assign(new TypeError('fetch failed'), {
      cause: Object.assign(new AggregateError([]), { errors: [{ code: 'ECONNREFUSED' }] }),
    });
    for (const thrown of [refused, aggregate]) {
      const api = createApiClient(config, (() => Promise.reject(thrown)) as typeof fetch);
      const err = await failure(api.listRepos());
      expect(err.kind).toBe('offline');
      expect(err.message).toContain('http://127.0.0.1:3001');
      expect(err.message).toContain('./scripts/dev.sh');
    }
  });

  it('network: a timeout aborts the request and says so', async () => {
    const hang = ((_url: string, init: RequestInit) =>
      new Promise((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(init.signal?.reason));
      })) as unknown as typeof fetch;
    const api = createApiClient(config, hang, { timeoutMs: 20 });
    const err = await failure(api.listRepos());
    expect(err.kind).toBe('network');
    expect(err.message).toContain('timed out');
  });

  it('network: any other transport failure', async () => {
    const api = createApiClient(config, (() => Promise.reject(new TypeError('fetch failed'))) as typeof fetch);
    const err = await failure(api.listRepos());
    expect(err.kind).toBe('network');
    expect(err.message).not.toContain('fetch failed');
  });

  it('maps HTTP statuses to model-facing text', async () => {
    const { api } = clientFor({
      'GET /repos': { status: 404, text: '{"message":"Route GET:/repos not found","error":"Not Found","statusCode":404}' },
      'GET /agents': { status: 422, json: { error: { code: 'validation', message: 'bad id' } } },
      'GET /pulls/p1/runs': { status: 429, json: { error: { code: 'rate_limited', message: 'slow down' } } },
      'GET /pulls/p1/reviews': { status: 500, json: { error: { code: 'internal', message: 'x'.repeat(1000) } } },
      'GET /pulls/p1/blast': { status: 404, json: { error: { code: 'not_found', message: 'Pull request not found' } } },
    });

    const noRoute = await failure(api.listRepos());
    expect(noRoute).toMatchObject({ kind: 'http', status: 404 });
    expect(noRoute.code).toBeUndefined();
    expect(noRoute.message).toBe('This DevDigest API has no GET /repos. Update and restart it.');

    const invalid = await failure(api.listAgents());
    expect(invalid).toMatchObject({ kind: 'http', status: 422, code: 'validation' });
    expect(invalid.message).toBe('DevDigest rejected the request: bad id.');

    const limited = await failure(api.listRuns('p1'));
    expect(limited).toMatchObject({ kind: 'http', status: 429 });
    expect(limited.message).toBe('DevDigest rate limit reached. Wait a minute and try again.');

    const broken = await failure(api.listReviews('p1'));
    expect(broken).toMatchObject({ kind: 'http', status: 500 });
    expect(broken.message).toContain('DevDigest API failed (500)');
    expect(broken.message.length).toBeLessThan(400);

    const other = await failure(clientFor({ 'GET /pulls/p1/blast': { status: 400, json: { error: { code: 'bad', message: 'nope' } } } }).api.getBlast('p1'));
    expect(other.message).toBe('DevDigest answered 400 for GET /pulls/p1/blast: nope. Check the arguments, then try again.');

    const missing = await failure(api.getBlast('p1'));
    expect(missing).toMatchObject({ kind: 'http', status: 404, code: 'not_found' });
    expect(missing.message).toContain('Pull request not found');
  });

  it('does not echo a non-JSON error body', async () => {
    const { api } = clientFor({ 'GET /repos': { status: 502, text: '<html>token=abc</html>' } });
    const err = await failure(api.listRepos());
    expect(err.message).not.toContain('token');
    expect(err.message).toContain('(502)');
  });

  it('bad_response: not JSON, or another shape', async () => {
    const { api } = clientFor({
      'GET /repos': { text: '<html>hello</html>' },
      'GET /agents': { json: { not: 'an array' } },
    });
    for (const call of [api.listRepos(), api.listAgents()]) {
      const err = await failure(call);
      expect(err.kind).toBe('bad_response');
      expect(err.message).toContain('Unexpected response from GET /');
      expect(err.message).toContain('Another service may be using this port');
    }
  });

  it('never retries: a failed POST is exactly one call', async () => {
    const { api, fake } = clientFor({ 'POST /pulls/pr-1/review': { status: 500, text: 'boom' } });
    await failure(api.triggerReview('pr-1', 'agent-1'));
    expect(fake.callsTo('POST /pulls/pr-1/review')).toHaveLength(1);
    expect(fake.calls).toHaveLength(1);
  });

  it('rejects redirects instead of following them', async () => {
    const seen: RequestInit[] = [];
    const spy = ((_url: string, init: RequestInit) => {
      seen.push(init);
      return Promise.reject(new TypeError('redirect mode is set to error'));
    }) as unknown as typeof fetch;
    const err = await failure(createApiClient(config, spy).listRepos());
    expect(err.kind).toBe('network');
    expect(seen[0]?.redirect).toBe('error');
  });
});

describe('createApiClient: permissions', () => {
  it('has exactly 11 methods and the only write is POST /pulls/:id/review', async () => {
    const seen: string[] = [];
    const recording = (async (input: string | URL | Request, init?: RequestInit) => {
      seen.push(`${(init?.method ?? 'GET').toUpperCase()} ${new URL(String(input)).pathname}`);
      return new Response('{}', { status: 500 });
    }) as typeof fetch;
    const api = createApiClient(config, recording);

    expect(Object.keys(api).sort()).toEqual(
      [
        'findPull',
        'getBlast',
        'getConventions',
        'getPull',
        'listActiveRuns',
        'listAgents',
        'listPulls',
        'listRepos',
        'listReviews',
        'listRuns',
        'triggerReview',
      ].sort(),
    );

    await Promise.allSettled([
      api.listRepos(),
      api.listAgents(),
      api.findPull('r1', 1),
      api.listPulls('r1'),
      api.getPull('p1'),
      api.triggerReview('p1', 'a1'),
      api.listRuns('p1'),
      api.listActiveRuns('p1'),
      api.listReviews('p1'),
      api.getConventions('r1'),
      api.getBlast('p1'),
    ]);

    expect(seen).toHaveLength(11);
    expect(seen.filter((r) => !r.startsWith('GET '))).toEqual(['POST /pulls/p1/review']);
  });
});
