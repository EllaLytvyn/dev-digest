import { describe, expect, it } from 'vitest';
import { registerGetConventions } from '../src/tools/get-conventions.js';
import { connect } from './helpers/connect.js';
import { convention, conventionsView, repo } from './helpers/fake-api.js';

const routes = (view: unknown) => ({ 'GET /repos': { json: [repo()] }, 'GET /repos/repo-1/conventions': { json: view } });
const call = (c: Awaited<ReturnType<typeof connect>>) =>
  c.client.callTool({ name: 'get_conventions', arguments: { repo: 'acme/shop' } });

describe('get_conventions', () => {
  it('returns only accepted rules: 3 accepted, 1 rejected, 2 undecided', async () => {
    const view = conventionsView({
      candidates: [
        convention({ id: 'a', rule: 'A', evidence_start_line: 4, category: 'style' }),
        convention({ id: 'b', rule: 'B' }),
        convention({ id: 'c', rule: 'C' }),
        convention({ id: 'd', rule: 'D', accepted: false, rejected: true }),
        convention({ id: 'e', rule: 'E', accepted: false }),
        convention({ id: 'f', rule: 'F', accepted: false }),
      ],
    });
    const c = await connect(registerGetConventions, routes(view));
    const res = await call(c);
    const sc = res.structuredContent as { total: number; conventions: { rule: string; line?: number }[]; hint?: string };
    expect(sc.total).toBe(3);
    expect(sc.conventions.map((x) => x.rule)).toEqual(['A', 'B', 'C']);
    expect(sc.conventions[0]).toMatchObject({ file: 'src/a.ts', line: 4, category: 'style' });
    expect(JSON.stringify(res)).not.toContain('evidence_snippet');
    expect(sc.hint).toBeUndefined();
    await c.close();
  });

  it('empty states are not errors and give different hints', async () => {
    const never = await connect(registerGetConventions, routes(conventionsView({ candidates: [], scan: null })));
    const r1 = await call(never);
    expect(r1.isError).toBeFalsy();
    expect((r1.structuredContent as { hint: string }).hint).toContain('not been scanned');

    const pending = await connect(
      registerGetConventions,
      routes(conventionsView({ candidates: [convention({ accepted: false }), convention({ id: 'x', accepted: false })] })),
    );
    const r2 = await call(pending);
    expect(r2.isError).toBeFalsy();
    expect((r2.structuredContent as { hint: string }).hint).toContain('2 suggested conventions are waiting');
    expect(pending.fake.calls.every((x) => x.method === 'GET')).toBe(true);
    await never.close();
    await pending.close();
  });

  it('sorts by confidence descending, ties keep API order', async () => {
    const candidates = [
      convention({ id: 'a', rule: 'A', confidence: 0.5 }),
      convention({ id: 'b', rule: 'B', confidence: 0.9 }),
      convention({ id: 'c', rule: 'C', confidence: 0.5 }),
      convention({ id: 'd', rule: 'D', confidence: 0.7 }),
    ];
    const c = await connect(registerGetConventions, routes(conventionsView({ candidates })));
    const sc = (await call(c)).structuredContent as { conventions: { rule: string }[] };
    expect(sc.conventions.map((x) => x.rule)).toEqual(['B', 'D', 'A', 'C']);
    await c.close();
  });

  it('keeps the highest-confidence 50 of 53', async () => {
    const candidates = Array.from({ length: 53 }, (_, i) => convention({ id: `c-${i}`, rule: `R${i}`, confidence: i === 52 ? 1 : 0.5 }));
    const c = await connect(registerGetConventions, routes(conventionsView({ candidates })));
    const sc = (await call(c)).structuredContent as { conventions: { rule: string }[] };
    expect(sc.conventions[0]?.rule).toBe('R52');
    await c.close();
  });

  it('caps at 50 accepted conventions and says how many exist', async () => {
    const candidates = Array.from({ length: 53 }, (_, i) => convention({ id: `c-${i}`, rule: `R${i}` }));
    const c = await connect(registerGetConventions, routes(conventionsView({ candidates })));
    const sc = (await call(c)).structuredContent as { total: number; conventions: unknown[]; hint: string };
    expect(sc.total).toBe(53);
    expect(sc.conventions).toHaveLength(50);
    expect(sc.hint).toContain('Showing the first 50 of 53');
    await c.close();
  });

  it('scanned with nothing accepted or pending says none were accepted', async () => {
    const view = conventionsView({ candidates: [convention({ accepted: false, rejected: true })] });
    const c = await connect(registerGetConventions, routes(view));
    const sc = (await call(c)).structuredContent as { total: number; hint: string };
    expect(sc.total).toBe(0);
    expect(sc.hint).toContain('No conventions have been accepted');
    await c.close();
  });
});
