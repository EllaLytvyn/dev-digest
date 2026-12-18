import { describe, expect, it } from 'vitest';
import { registerGetFindings } from '../src/tools/get-findings.js';
import { connect } from './helpers/connect.js';
import { agent, finding, prMeta, repo, reviewRecord, runSummary } from './helpers/fake-api.js';

const base = {
  'GET /repos': { json: [repo()] },
  'GET /agents': { json: [agent(), agent({ id: 'agent-2', name: 'Perf' })] },
  'GET /repos/repo-1/pulls/7': { json: prMeta() },
};
const runs = [
  runSummary({ run_id: 'run-3', agent_id: 'agent-2', agent_name: 'Perf' }),
  runSummary({ run_id: 'run-2' }),
  runSummary({ run_id: 'run-1' }),
];
const reviews = [
  reviewRecord({ run_id: 'run-3', agent_id: 'agent-2', agent_name: 'Perf', verdict: 'approve', findings: [] }),
  reviewRecord({ id: 'rev-2', run_id: 'run-2', findings: [finding(), finding({ id: 'f-2', start_line: 9 })] }),
  reviewRecord({ id: 'rev-1', run_id: 'run-1', verdict: 'request_changes' }),
];
const routes = (r = runs) => ({
  ...base,
  'GET /pulls/pr-1/runs': { json: r },
  'GET /pulls/pr-1/reviews': { json: reviews },
});
const get = (c: Awaited<ReturnType<typeof connect>>, args: Record<string, unknown> = {}) =>
  c.client.callTool({ name: 'get_findings', arguments: { repo: 'acme/shop', pr: 7, ...args } });
type Sc = { run_id: string; verdict: string; total: number; findings: unknown[] };

describe('get_findings', () => {
  it('reads the latest run, or the latest one of an agent, and never POSTs', async () => {
    const c = await connect(registerGetFindings, routes());
    expect((await get(c)).structuredContent).toMatchObject({ run_id: 'run-3', verdict: 'approve' });
    const byAgent = (await get(c, { agent: 'security' })).structuredContent as Sc;
    expect(byAgent).toMatchObject({ run_id: 'run-2', total: 2 });
    // Blank form fields count as omitted.
    expect((await get(c, { agent: '' })).structuredContent).toMatchObject({ run_id: 'run-3' });
    expect(c.fake.calls.some((x) => x.method === 'POST')).toBe(false);
    await c.close();
  });

  it('asks for the PR number only; repo and agent are optional', async () => {
    const c = await connect(registerGetFindings, routes());
    const { tools } = await c.client.listTools();
    const schema = tools[0]?.inputSchema as { properties: object; required?: string[] };
    expect(Object.keys(schema.properties)).toEqual(['pr', 'repo', 'agent']);
    expect(schema.required).toEqual(['pr']);
    const res = await c.client.callTool({ name: 'get_findings', arguments: { pr: 7 } });
    expect(res.structuredContent).toMatchObject({ repo: 'acme/shop', run_id: 'run-3' });
    await c.close();
  });

  it('no runs is an error naming run_agent_on_pr', async () => {
    const empty = await connect(registerGetFindings, routes([]));
    const res = await get(empty);
    expect(res.isError).toBe(true);
    expect(JSON.stringify(res)).toContain('Start one with run_agent_on_pr');
    await empty.close();
  });

  it('zero findings is not an error; pr "2" is coerced and shown as a number in tools/list', async () => {
    const c = await connect(registerGetFindings, {
      ...routes(),
      'GET /repos/repo-1/pulls/2': { json: prMeta({ number: 2 }) },
    });
    const res = await get(c, { pr: '2' });
    expect(res.isError).toBeFalsy();
    expect(res.structuredContent).toMatchObject({ pr: 2, total: 0, status: 'done' });

    const { tools } = await c.client.listTools();
    const props = (tools[0]?.inputSchema as { properties: Record<string, { type?: string; description?: string }> }).properties;
    expect(props.pr?.type).toMatch(/number|integer/);
    for (const p of Object.values(props)) expect(p.description).toBeTruthy();
    await c.close();
  });

  it('rejects pr above int4 without any API call', async () => {
    const c = await connect(registerGetFindings, routes());
    const res = await get(c, { pr: 2147483648 });
    expect(res.isError).toBe(true);
    expect(c.fake.calls).toHaveLength(0);
    await c.close();
  });

  it('a failed latest run falls back to the older finished one and says so', async () => {
    const c = await connect(
      registerGetFindings,
      routes([runSummary({ run_id: 'run-9', status: 'failed', error: 'boom' }), runSummary({ run_id: 'run-2' })]),
    );
    const res = await get(c);
    expect(res.isError).toBeFalsy();
    expect(res.structuredContent).toMatchObject({ run_id: 'run-2', total: 2 });
    const { hint } = res.structuredContent as { hint: string };
    expect(hint).toContain('older run');
    expect(hint).toContain('Run run-9 failed: boom');
    await c.close();
  });
});
