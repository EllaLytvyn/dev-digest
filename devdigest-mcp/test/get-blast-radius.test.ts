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
      symbols: { callers: unknown[]; callers_total: number }[];
      endpoints: string[];
    };
    expect(sc.summary).toBe('Wide impact.');
    expect(sc.symbols).toHaveLength(10);
    expect(sc.symbols[0]?.callers).toHaveLength(5);
    expect(sc.symbols[0]?.callers_total).toBe(8);
    expect(sc.totals).toEqual({ changed_symbols: 1, callers: 96, endpoints: 12, crons: 1 });
    expect(sc.endpoints).toHaveLength(12);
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

  it('no changed symbols is not an error and hints at indexing', async () => {
    const c = await connect(registerGetBlastRadius, {
      ...base,
      'GET /pulls/pr-1/blast': { json: { changed_symbols: [], downstream: [], summary: 'No indexed symbols.' } },
    });
    const res = await c.client.callTool({ name: 'get_blast_radius', arguments: args });
    expect(res.isError).toBeFalsy();
    expect((res.structuredContent as { hint: string }).hint).toContain('indexed');
    await c.close();
  });
});
