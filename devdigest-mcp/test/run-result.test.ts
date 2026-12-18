import { describe, expect, it } from 'vitest';
import { ToolError } from '../src/errors.js';
import { loadRunResult, MAX_FINDINGS, RunResultSchema, type RunRef } from '../src/run-result.js';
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

  it('returns all findings at once, worst first; dismissed are only counted aside', async () => {
    const r = await loadRunResult(api([review]), ref, runSummary());
    expect(r).toMatchObject({ status: 'done', total: 23, returned: 23, verdict: 'comment', score: 80, repo: 'acme/shop', pr: 7 });
    expect(r.counts).toEqual({ critical: 3, warning: 8, suggestion: 12 });
    expect(r.hidden_dismissed).toBe(2);
    expect(r.findings[0]?.severity).toBe('CRITICAL');
    expect(r.findings.some((f) => f.file === 'src/d.ts')).toBe(false);
    expect(r.hint).toBeUndefined();
    expect(RunResultSchema.safeParse(r).success).toBe(true);
  });

  it('above the cap keeps the most severe and says where the rest is', async () => {
    const extra = Array.from({ length: 20 }, (_, i) => finding({ id: `x${i}`, severity: 'SUGGESTION', file: 'src/x.ts', start_line: i + 1 }));
    const r = await loadRunResult(api([reviewRecord({ findings: [...manyFindings(), ...extra] })]), ref, runSummary());
    expect(r).toMatchObject({ total: 43, returned: MAX_FINDINGS });
    expect(r.findings.filter((f) => f.severity !== 'SUGGESTION')).toHaveLength(11);
    expect(r.hint).toContain('30 most severe of 43');
  });

  it('keeps null verdict and score', async () => {
    const r = await loadRunResult(api([reviewRecord({ verdict: null, score: null, findings: [finding()] })]), ref, runSummary());
    expect(r).toMatchObject({ verdict: null, score: null });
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
