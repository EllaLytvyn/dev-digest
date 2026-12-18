import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerRunAgentOnPr } from '../src/tools/run-agent-on-pr.js';
import { connect, type Connected } from './helpers/connect.js';
import {
  agent,
  finding,
  prDetail,
  prMeta,
  repo,
  reviewRecord,
  runSummary,
  sequence,
  type FakeRoutes,
} from './helpers/fake-api.js';

// Fake timers also move the client's own request timeout, so give callTool plenty of room.
const CALL_OPTIONS = { timeout: 600_000 };
const ARGS = { repo: 'acme/shop', pr: 7, agent: 'Security' };
const POST = 'POST /pulls/pr-1/review';
const RUNS = 'GET /pulls/pr-1/runs';
const SYNC = 'GET /repos/repo-1/pulls';

const target = { run_id: 'run-1', agent_id: 'agent-1', agent_name: 'Security' };

function routes(over: FakeRoutes = {}): FakeRoutes {
  return {
    'GET /repos': { json: [repo()] },
    'GET /agents': { json: [agent(), agent({ id: 'agent-2', name: 'Perf' })] },
    'GET /repos/repo-1/pulls/7': { json: prMeta() },
    'GET /pulls/pr-1/runs/active': { json: [] },
    'GET /pulls/pr-1': { json: prDetail() },
    [POST]: { json: { pr_id: 'pr-1', runs: [target], reviews: [] } },
    [RUNS]: { json: [runSummary()] },
    'GET /pulls/pr-1/reviews': { json: [reviewRecord({ findings: [finding()] })] },
    [SYNC]: { json: [prMeta()] },
    ...over,
  };
}

let conn: Connected | undefined;

async function setup(over: FakeRoutes = {}, config = {}): Promise<Connected> {
  conn = await connect(registerRunAgentOnPr, routes(over), config);
  return conn;
}

async function call(c: Connected, args: Record<string, unknown> = ARGS) {
  const pending = c.client.callTool({ name: 'run_agent_on_pr', arguments: args }, CALL_OPTIONS);
  await vi.advanceTimersByTimeAsync(0);
  return pending;
}

/** Runs a call while advancing fake time past the whole wait. */
async function callAndWait(c: Connected, args: Record<string, unknown> = ARGS, ms = 60_000) {
  const pending = c.client.callTool({ name: 'run_agent_on_pr', arguments: args }, CALL_OPTIONS);
  await vi.advanceTimersByTimeAsync(ms);
  return pending;
}

const text = (r: { content?: unknown }): string => JSON.stringify(r.content);

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(async () => {
  vi.useRealTimers();
  await conn?.close();
  conn = undefined;
});

describe('run_agent_on_pr: finished runs', () => {
  it('done: one POST, verdict and findings', async () => {
    const c = await setup();
    const res = await call(c);
    expect(res.isError).toBeFalsy();
    expect(res.structuredContent).toMatchObject({
      status: 'done',
      run_id: 'run-1',
      verdict: 'comment',
      score: 80,
      total: 1,
      joined_existing_run: false,
    });
    expect(c.fake.callsTo(POST)).toHaveLength(1);
    expect(c.fake.callsTo(POST)[0]?.body).toEqual({ agentId: 'agent-1' });
  });

  it('failed and cancelled: isError with the reason, the run_id and a next step', async () => {
    const failed = await setup({ [RUNS]: { json: [runSummary({ status: 'failed', error: 'no provider key' })] } });
    const f = await call(failed);
    expect(f.isError).toBe(true);
    expect(text(f)).toContain('run-1');
    expect(text(f)).toContain('no provider key');
    expect(text(f)).toContain('call run_agent_on_pr again');
    await failed.close();

    const cancelled = await setup({ [RUNS]: { json: [runSummary({ status: 'cancelled' })] } });
    const r = await call(cancelled);
    expect(r.isError).toBe(true);
    expect(text(r)).toContain('run-1 was cancelled');
  });

  it('a disabled agent still runs', async () => {
    const c = await setup({ 'GET /agents': { json: [agent({ enabled: false })] } });
    const res = await call(c);
    expect(res.isError).toBeFalsy();
    expect(c.fake.callsTo(POST)).toHaveLength(1);
  });
});

describe('run_agent_on_pr: time runs out', () => {
  it.each([
    ['null status', null],
    ['unknown status', 'queued-somewhere'],
    ['running', 'running'],
  ])('%s: status running, not an error, with repo, pr and run_id', async (_name, status) => {
    const c = await setup({ [RUNS]: { json: [runSummary({ status })] } }, { runWaitMs: 7000 });
    const res = await callAndWait(c);
    expect(res.isError).toBeFalsy();
    expect(res.structuredContent).toMatchObject({ status: 'running', repo: 'acme/shop', pr: 7, run_id: 'run-1' });
    expect(c.fake.callsTo(POST)).toHaveLength(1);
    // Immediate poll, then every 3 s: t=0, 3, 6, 7.
    expect(c.fake.callsTo(RUNS)).toHaveLength(4);
  });

  it('progress keeps a client with a 60 s limit waiting until a 90 s review returns its findings', async () => {
    const running = { json: [runSummary({ status: 'running' })] };
    const over = { [RUNS]: sequence(...Array.from({ length: 30 }, () => running), { json: [runSummary()] }) };
    const c = await setup(over, { runWaitMs: 600_000 });
    const seen: number[] = [];
    const pending = c.client.callTool(
      { name: 'run_agent_on_pr', arguments: ARGS },
      { timeout: 60_000, resetTimeoutOnProgress: true, onprogress: (p) => seen.push(p.progress) },
    );
    await vi.advanceTimersByTimeAsync(95_000);
    const res = await pending;
    expect(res.structuredContent).toMatchObject({ status: 'done', total: 1 });
    expect(seen).toHaveLength(30);
    expect(seen).toEqual([...seen].sort((a, b) => a - b));
    expect(seen.at(-1)).toBe(90);
  });

  it('two read errors then done is a success; three in a row fail with the run_id', async () => {
    const boom = { status: 500, json: { error: { code: 'x', message: 'boom' } } };
    const ok = { json: [runSummary()] };
    const c = await setup({ [RUNS]: sequence(boom, boom, ok) }, { runWaitMs: 60_000 });
    const res = await callAndWait(c);
    expect(res.structuredContent).toMatchObject({ status: 'done' });
    await c.close();

    const bad = await setup({ [RUNS]: sequence(boom, boom, boom, ok) }, { runWaitMs: 60_000 });
    const failed = await callAndWait(bad);
    expect(failed.isError).toBe(true);
    expect(text(failed)).toContain('run-1');
    expect(text(failed)).toContain('Do not start it again');
    expect(bad.fake.callsTo(POST)).toHaveLength(1);
  });

  it('a run that disappears is reported as deleted', async () => {
    const c = await setup({ [RUNS]: { json: [] } });
    const res = await call(c);
    expect(res.isError).toBe(true);
    expect(text(res)).toContain('was deleted');
  });

  it('client abort stops the polling and never cancels the run', async () => {
    const c = await setup({ [RUNS]: { json: [runSummary({ status: 'running' })] } }, { runWaitMs: 600_000 });
    const ac = new AbortController();
    const pending = c.client.callTool({ name: 'run_agent_on_pr', arguments: ARGS }, { ...CALL_OPTIONS, signal: ac.signal });
    const settled = pending.then(
      () => 'ok',
      () => 'aborted',
    );
    await vi.advanceTimersByTimeAsync(7000);
    const before = c.fake.callsTo(RUNS).length;
    expect(before).toBeGreaterThan(1);
    ac.abort();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(await settled).toBe('aborted');
    expect(c.fake.callsTo(RUNS).length).toBeLessThanOrEqual(before + 1);
    expect(c.fake.calls.some((x) => x.path.includes('cancel'))).toBe(false);
  });
});

describe('run_agent_on_pr: one paid run at most', () => {
  it('joins an active run of the same agent without a POST', async () => {
    const c = await setup({ 'GET /pulls/pr-1/runs/active': { json: [{ run_id: 'run-9', agent_id: 'agent-1' }] }, [RUNS]: { json: [runSummary({ run_id: 'run-9' })] }, 'GET /pulls/pr-1/reviews': { json: [reviewRecord({ run_id: 'run-9' })] } });
    const res = await call(c);
    expect(res.structuredContent).toMatchObject({ run_id: 'run-9', joined_existing_run: true });
    expect(c.fake.callsTo(POST)).toHaveLength(0);
  });

  it('an active run of another agent does not block a new one', async () => {
    const c = await setup({ 'GET /pulls/pr-1/runs/active': { json: [{ run_id: 'run-9', agent_id: 'agent-2' }] } });
    const res = await call(c);
    expect(res.structuredContent).toMatchObject({ run_id: 'run-1', joined_existing_run: false });
    expect(c.fake.callsTo(POST)).toHaveLength(1);
  });

  it('an unknown agent starts nothing', async () => {
    const c = await setup();
    const res = await call(c, { ...ARGS, agent: 'Nobody' });
    expect(res.isError).toBe(true);
    expect(text(res)).toContain('not found');
    expect(c.fake.callsTo(POST)).toHaveLength(0);
  });

  it('syncs the list before the POST only when head_sha changed', async () => {
    const changed = await setup({ 'GET /pulls/pr-1': { json: prDetail({ head_sha: 'sha-2' }) } });
    await call(changed);
    const order = changed.fake.calls.map((x) => `${x.method} ${x.path}`);
    // resolvePull found the PR via findPull, so the only list call is the sync.
    expect(changed.fake.callsTo(SYNC)).toHaveLength(1);
    expect(order.indexOf(`GET ${'/repos/repo-1/pulls'}`)).toBeLessThan(order.indexOf(POST));
    await changed.close();

    const same = await setup();
    await call(same);
    expect(same.fake.callsTo(SYNC)).toHaveLength(0);
  });

  it('no diff: no POST and "Nothing was started"', async () => {
    const noFiles = await setup({ 'GET /pulls/pr-1': { json: prDetail({ files: [] }) } });
    const a = await call(noFiles);
    expect(a.isError).toBe(true);
    expect(text(a)).toContain('Nothing was started');
    expect(noFiles.fake.callsTo(POST)).toHaveLength(0);
    await noFiles.close();

    const noPatch = await setup({
      'GET /pulls/pr-1': { json: prDetail({ files: [{ path: 'a.ts', additions: 1, deletions: 0, patch: null }] }) },
      'GET /repos': { json: [repo({ clone_path: null })] },
    });
    const b = await call(noPatch);
    expect(b.isError).toBe(true);
    expect(noPatch.fake.callsTo(POST)).toHaveLength(0);
  });

  it('a POST timeout says the run may have started and is not repeated', async () => {
    const c = await setup({
      [POST]: () => {
        throw Object.assign(new Error('timeout'), { name: 'TimeoutError' });
      },
    });
    const res = await call(c);
    expect(res.isError).toBe(true);
    expect(text(res)).toContain('may have started');
    expect(text(res)).toContain('Check get_findings');
    expect(c.fake.callsTo(POST)).toHaveLength(1);
  });

  it('429 and 422 on the POST say nothing was started', async () => {
    const limited = await setup({ [POST]: { status: 429, json: { error: { code: 'rate_limited', message: 'slow' } } } });
    const a = await call(limited);
    expect(a.isError).toBe(true);
    expect(text(a)).toContain('rate limit');
    expect(text(a)).toContain('Nothing was started');
    expect(limited.fake.callsTo(POST)).toHaveLength(1);
    await limited.close();

    const invalid = await setup({ [POST]: { status: 422, json: { error: { code: 'invalid', message: 'bad agent' } } } });
    const b = await call(invalid);
    expect(b.isError).toBe(true);
    expect(text(b)).toContain('Nothing was started');
    expect(invalid.fake.callsTo(POST)).toHaveLength(1);
  });

  it('a PR with no stored id starts nothing', async () => {
    const c = await setup({ 'GET /repos/repo-1/pulls/7': { json: prMeta({ id: null }) } });
    const res = await call(c);
    expect(res.isError).toBe(true);
    expect(text(res)).toContain('Nothing was started');
    expect(c.fake.callsTo(POST)).toHaveLength(0);
  });

  it('a POST answering with no runs may have started one and is not repeated', async () => {
    const c = await setup({ [POST]: { json: { pr_id: 'pr-1', runs: [], reviews: [] } } });
    const res = await call(c);
    expect(res.isError).toBe(true);
    expect(text(res)).toContain('may have started');
    expect(c.fake.callsTo(POST)).toHaveLength(1);
  });

  it('an offline POST says nothing was started and is tried once', async () => {
    const c = await setup({
      [POST]: () => {
        throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } });
      },
    });
    const res = await call(c);
    expect(res.isError).toBe(true);
    expect(text(res)).toContain('Nothing was started');
    expect(c.fake.callsTo(POST)).toHaveLength(1);
  });

  it('a 5xx on the POST may have started a run', async () => {
    const c = await setup({ [POST]: { status: 500, json: { error: { code: 'x', message: 'boom' } } } });
    const res = await call(c);
    expect(text(res)).toContain('may have started');
    expect(c.fake.callsTo(POST)).toHaveLength(1);
  });
});
