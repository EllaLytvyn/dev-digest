import { describe, expect, it } from 'vitest';
import { ToolError } from '../src/errors.js';
import { loadRunResult, RunResultSchema, type RunRef } from '../src/run-result.js';
import { handle, prArg } from '../src/tools/common.js';
import { connect } from './helpers/connect.js';
import { finding, reviewRecord, runSummary } from './helpers/fake-api.js';

const ref: RunRef = { repo: 'acme/shop', pr: 7, prId: 'pr-1' };
const reviewsRoute = (r: unknown[]) => ({ 'GET /pulls/pr-1/reviews': { json: r } });

function api(reviews: ReturnType<typeof reviewRecord>[]) {
  return { listReviews: async () => reviews };
}

/** 23 findings: 3 critical, 8 warning, 12 suggestion (+ 2 dismissed warnings that must stay hidden). */
function manyFindings() {
  const make = (n: number, severity: string, prefix: string, extra: Record<string, unknown> = {}) =>
    Array.from({ length: n }, (_, i) =>
      finding({ id: `${prefix}${String(i).padStart(2, '0')}`, severity, file: `src/${prefix}.ts`, start_line: i + 1, ...extra }),
    );
  return [
    ...make(12, 'SUGGESTION', 's'),
    ...make(3, 'CRITICAL', 'c'),
    ...make(8, 'WARNING', 'w'),
    ...make(2, 'WARNING', 'd', { dismissed_at: '2026-12-02T00:00:00Z' }),
  ];
}

describe('loadRunResult: done', () => {
  const review = reviewRecord({ findings: manyFindings() });

  it('pages 23 findings as 10/10/3 without repeats and with a next-page hint', async () => {
    const run = runSummary();
    const pages = [];
    for (const offset of [0, 10, 20]) pages.push(await loadRunResult(api([review]), ref, run, { offset }));
    expect(pages.map((p) => p.returned)).toEqual([10, 10, 3]);
    const keys = pages.flatMap((p) => p.findings.map((f) => `${f.file}:${f.line}`));
    expect(new Set(keys).size).toBe(23);
    expect(pages[0]?.findings[0]?.severity).toBe('CRITICAL');
    expect(pages[0]?.hint).toContain('offset 10');
    expect(pages[1]?.hint).toContain('offset 20');
    expect(pages[2]?.hint).toBeUndefined();
    expect(pages[0]).toMatchObject({ status: 'done', total: 23, verdict: 'comment', score: 80, repo: 'acme/shop', pr: 7 });
    expect(RunResultSchema.safeParse(pages[0]).success).toBe(true);
  });

  it('min_severity narrows total but never counts; dismissed are only counted aside', async () => {
    const all = await loadRunResult(api([review]), ref, runSummary());
    const crit = await loadRunResult(api([review]), ref, runSummary(), { minSeverity: 'CRITICAL' });
    expect(crit.counts).toEqual(all.counts);
    expect(all.counts).toEqual({ critical: 3, warning: 8, suggestion: 12 });
    expect(crit.total).toBe(3);
    expect(all.hidden_dismissed).toBe(2);
    const warn = await loadRunResult(api([review]), ref, runSummary(), { minSeverity: 'WARNING', limit: 50 });
    expect(warn.total).toBe(11);
    expect(warn.findings.some((f) => f.file === 'src/d.ts')).toBe(false);
  });

  it('an offset beyond the end returns nothing and says how to restart', async () => {
    const r = await loadRunResult(api([review]), ref, runSummary(), { offset: 99 });
    expect(r.findings).toEqual([]);
    expect(r.hint).toContain('offset 0');
  });

  it('keeps null verdict and score; detailed adds the long fields', async () => {
    const r = await loadRunResult(
      api([reviewRecord({ verdict: null, score: null, findings: [finding()] })]),
      ref,
      runSummary(),
      { format: 'detailed' },
    );
    expect(r).toMatchObject({ verdict: null, score: null });
    expect(r.findings[0]).toMatchObject({ id: 'f-1', category: 'bug', end_line: 4, suggestion: null });
  });

  it('ignores summary-kind reviews and other runs; a missing review says it was deleted', async () => {
    const r = await loadRunResult(
      api([reviewRecord({ kind: 'summary' }), reviewRecord({ run_id: 'other' })]),
      ref,
      runSummary(),
    );
    expect(r).toMatchObject({ status: 'done', findings: [], total: 0 });
    expect(r.hint).toContain('deleted in the web app');
  });
});

describe('loadRunResult: other statuses', () => {
  const none = api([]);

  it('failed and cancelled become ToolErrors with a next step', async () => {
    await expect(loadRunResult(none, ref, runSummary({ status: 'failed', error: 'No provider key.' }))).rejects.toThrow(
      'Run run-1 failed: No provider key. Fix the cause (often a provider key in Settings), then call run_agent_on_pr again.',
    );
    await expect(loadRunResult(none, ref, runSummary({ status: 'failed', error: null }))).rejects.toThrow(
      /failed: No error text was saved\. Fix the cause/,
    );
    const err = await loadRunResult(none, ref, runSummary({ status: 'cancelled' })).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ToolError);
    expect((err as Error).message).toBe('Run run-1 was cancelled. Call run_agent_on_pr to start a new one.');
  });

  it.each(['running', 'queued', null])('status %s is "running" with no findings', async (status) => {
    const r = await loadRunResult(none, ref, runSummary({ status }));
    expect(r).toMatchObject({ status: 'running', findings: [], total: 0, run_id: 'run-1' });
    expect(r.hint).toContain('get_findings');
  });
});

describe('results over MCP (assumption A1 and error hygiene)', () => {
  it('structuredContent and a text block with the same JSON, with no content passed by hand', async () => {
    const c = await connect(
      (server, deps) => {
        server.registerTool(
          'probe',
          { description: 'probe', inputSchema: undefined, outputSchema: RunResultSchema },
          async () => {
            const data = await loadRunResult(deps.api, ref, runSummary());
            return { structuredContent: data };
          },
        );
        server.registerTool(
          'handled',
          { description: 'handled', inputSchema: undefined, outputSchema: RunResultSchema },
          async () => handle(deps.log, () => loadRunResult(deps.api, ref, runSummary())),
        );
        server.registerTool('boom', { description: 'boom', inputSchema: undefined }, async () =>
          handle(deps.log, async () => {
            throw new Error('secret');
          }),
        );
        server.registerTool('rejects', { description: 'rejects', inputSchema: undefined }, async () =>
          handle(deps.log, async () => {
            throw new ToolError('Run x was cancelled. Call run_agent_on_pr to start a new one.');
          }),
        );
      },
      reviewsRoute([reviewRecord({ findings: [finding()] })]),
    );

    // A1: omitting `content` makes the SDK add the text block itself.
    const bare = await c.client.callTool({ name: 'probe', arguments: {} });
    expect(bare.structuredContent).toMatchObject({ status: 'done', total: 1 });
    const text = (bare.content as Array<{ type: string; text: string }>)[0];
    expect(text?.type).toBe('text');
    expect(JSON.parse(text?.text ?? '')).toEqual(bare.structuredContent);

    const ok = await c.client.callTool({ name: 'handled', arguments: {} });
    expect(ok.isError).toBeFalsy();
    expect(JSON.parse((ok.content as Array<{ text: string }>)[0]?.text ?? '')).toEqual(ok.structuredContent);

    const failed = await c.client.callTool({ name: 'boom', arguments: {} });
    expect(failed.isError).toBe(true);
    expect(JSON.stringify(failed)).not.toContain('secret');
    expect(c.logs.join('\n')).toContain('secret');

    const typed = await c.client.callTool({ name: 'rejects', arguments: {} });
    expect(typed).toMatchObject({ isError: true, content: [{ type: 'text', text: expect.stringContaining('was cancelled') }] });
    await c.close();
  });

  it('pr argument coerces numeric strings and rejects zero', async () => {
    expect(prArg.parse('482')).toBe(482);
    expect(() => prArg.parse('0')).toThrow();
  });
});
