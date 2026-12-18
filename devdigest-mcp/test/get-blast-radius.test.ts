import { describe, expect, it } from 'vitest';
import { registerGetBlastRadius } from '../src/tools/get-blast-radius.js';
import { connect } from './helpers/connect.js';
import { blastRadius, prDetail, prMeta, repo } from './helpers/fake-api.js';

const base = {
  'GET /repos': { json: [repo()] },
  'GET /repos/repo-1/pulls/7': { json: prMeta() },
  'GET /pulls/pr-1': { json: prDetail() },
};
const args = { repo: 'acme/shop', pr: 7 };

describe('get_blast_radius', () => {
  it('loads the PR before the blast and caps 12 symbols x 8 callers to 10 x 5 with full totals', async () => {
    const downstream = Array.from({ length: 12 }, (_, i) => ({
      symbol: `s${i}`,
      callers: Array.from({ length: 8 }, (_, j) => ({ name: `c${j}`, file: 'src/b.ts', line: j + 1 })),
      callers_total: 8,
      endpoints_affected: [`GET /e${i}`],
      crons_affected: i === 0 ? ['nightly'] : [],
    }));
    const c = await connect(registerGetBlastRadius, {
      ...base,
      'GET /pulls/pr-1/blast': { json: blastRadius({ downstream, summary: 'Wide impact.' }) },
    });
    const res = await c.client.callTool({ name: 'get_blast_radius', arguments: args });
    const sc = res.structuredContent as {
      summary: string;
      totals: Record<string, number>;
      symbols: { callers: unknown[]; callers_total: number; endpoints: string[]; crons: string[] }[];
      endpoints: string[];
      truncated: boolean;
      hint: string;
    };
    expect(sc.summary).toBe('Wide impact.');
    expect(sc.symbols).toHaveLength(10);
    expect(sc.symbols[0]?.callers).toHaveLength(5);
    expect(sc.symbols[0]?.callers_total).toBe(8);
    expect(sc.totals).toEqual({ changed_symbols: 12, callers: 96, endpoints: 12, crons: 1 });
    expect(sc.endpoints).toHaveLength(12);
    expect(sc.symbols[0]?.endpoints).toEqual(['GET /e0']);
    expect(sc.symbols[0]?.crons).toEqual(['nightly']);
    expect(sc.symbols[1]?.endpoints).toEqual(['GET /e1']);
    expect(sc.symbols[1]?.crons).toEqual([]);
    expect(sc.truncated).toBe(true);
    expect(sc.hint).toContain('symbols 10 of 12');
    expect(sc.hint).toContain('callers 50 of 80');
    const order = c.fake.calls.map((x) => x.path);
    expect(order.indexOf('/pulls/pr-1')).toBeGreaterThanOrEqual(0);
    expect(order.indexOf('/pulls/pr-1')).toBeLessThan(order.indexOf('/pulls/pr-1/blast'));
    await c.close();
  });

  it('caps endpoints and crons at 20 with full totals', async () => {
    const downstream = [
      {
        symbol: 's0',
        callers: [],
        callers_total: 0,
        endpoints_affected: Array.from({ length: 25 }, (_, i) => `GET /e${i}`),
        crons_affected: Array.from({ length: 22 }, (_, i) => `cron${i}`),
      },
    ];
    const c = await connect(registerGetBlastRadius, {
      ...base,
      'GET /pulls/pr-1/blast': { json: blastRadius({ downstream }) },
    });
    const res = await c.client.callTool({ name: 'get_blast_radius', arguments: args });
    const sc = res.structuredContent as { totals: { endpoints: number; crons: number }; endpoints: string[]; crons: string[] };
    expect(sc.endpoints).toHaveLength(20);
    expect(sc.crons).toHaveLength(20);
    expect(sc.totals).toMatchObject({ endpoints: 25, crons: 22 });
    await c.close();
  });

  it('callers_total from the API wins over the capped callers list', async () => {
    const downstream = [
      {
        symbol: 's0',
        callers: Array.from({ length: 20 }, (_, j) => ({ name: `c${j}`, file: 'src/b.ts', line: j + 1 })),
        callers_total: 25,
        endpoints_affected: [],
        crons_affected: [],
      },
    ];
    const c = await connect(registerGetBlastRadius, {
      ...base,
      'GET /pulls/pr-1/blast': { json: blastRadius({ downstream }) },
    });
    const res = await c.client.callTool({ name: 'get_blast_radius', arguments: args });
    const sc = res.structuredContent as { totals: { callers: number }; symbols: { callers_total: number }[] };
    expect(sc.totals.callers).toBe(25);
    expect(sc.symbols[0]?.callers_total).toBe(25);
    await c.close();
  });

  it('a complete answer is not truncated and has no hint', async () => {
    const c = await connect(registerGetBlastRadius, {
      ...base,
      'GET /pulls/pr-1/blast': { json: blastRadius() },
    });
    const res = await c.client.callTool({ name: 'get_blast_radius', arguments: args });
    const sc = res.structuredContent as Record<string, unknown>;
    expect(sc).toMatchObject({ truncated: false, degraded: false, reason: null, indexed_sha: 'abc123' });
    expect(sc).not.toHaveProperty('hint');
    await c.close();
  });

  it('partial and missing index are degraded with different hints, not errors', async () => {
    const hints: string[] = [];
    for (const reason of ['index_partial', 'no_data', 'flag_off']) {
      const c = await connect(registerGetBlastRadius, {
        ...base,
        'GET /pulls/pr-1/blast': {
          json: blastRadius({ degraded: true, reason, ...(reason === 'index_partial' ? {} : { downstream: [], changed_symbols: [] }) }),
        },
      });
      const res = await c.client.callTool({ name: 'get_blast_radius', arguments: args });
      expect(res.isError).toBeFalsy();
      const sc = res.structuredContent as { degraded: boolean; reason: string; hint: string };
      expect(sc).toMatchObject({ degraded: true, reason });
      hints.push(sc.hint);
      await c.close();
    }
    expect(hints[0]).toContain('may be more callers');
    expect(hints[1]).toContain('Resync');
    expect(hints[2]).toContain('turned off');
    expect(new Set(hints).size).toBe(3);
  });

  it('a full index with no symbols says the PR changes no indexed symbols', async () => {
    const c = await connect(registerGetBlastRadius, {
      ...base,
      'GET /pulls/pr-1/blast': { json: blastRadius({ changed_symbols: [], downstream: [], summary: 'No indexed symbols.' }) },
    });
    const res = await c.client.callTool({ name: 'get_blast_radius', arguments: args });
    expect(res.isError).toBeFalsy();
    const hint = (res.structuredContent as { hint: string }).hint;
    expect(hint).toContain('does not change any indexed symbols');
    expect(hint).not.toMatch(/index(ed)? (is|yet)/);
    await c.close();
  });

  it('an unknown PR is an error with a useful text', async () => {
    const c = await connect(registerGetBlastRadius, {
      'GET /repos': { json: [repo()] },
      'GET /repos/repo-1/pulls/7': { status: 404, json: { error: { code: 'not_found', message: 'nope' } } },
      'GET /repos/repo-1/pulls': { json: [] },
    });
    const res = await c.client.callTool({ name: 'get_blast_radius', arguments: args });
    expect(res.isError).toBe(true);
    expect(JSON.stringify(res)).toContain('7');
    await c.close();
  });
});
