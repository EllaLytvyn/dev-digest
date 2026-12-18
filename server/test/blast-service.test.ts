import { describe, expect, it, vi } from 'vitest';
import { PrBlast, type BlastDegradedReason } from '@devdigest/shared';
import { NO_SYMBOLS, REASON_SUMMARY, blastReason, toPrBlast } from '../src/modules/blast/helpers.js';
import { BlastService, type BlastServiceDeps } from '../src/modules/blast/service.js';

type Caller = { file: string; symbol: string; viaSymbol: string; line: number; rank: number };
const caller = (file: string, viaSymbol: string, line = 1, rank = 0): Caller => ({
  file,
  symbol: 'fn',
  viaSymbol,
  line,
  rank,
});
const opts = { reason: null, indexedSha: 'abc', maxCallersPerSymbol: 20 } as const;

function makeService(
  state: { status: string; degradedReason?: BlastDegradedReason },
  o: { pull?: boolean; indexEnabled?: boolean; callers?: Caller[]; facadeDegraded?: boolean } = {},
) {
  const getBlastRadius = vi.fn<BlastServiceDeps['repoIntel']['getBlastRadius']>(async () => ({
    changedSymbols: [{ name: 'a', file: 'src/a.ts', kind: 'function' }],
    callers: o.callers ?? [caller('src/b.ts', 'a')],
    factsByFile: { 'src/secret-caller.ts': { endpoints: ['GET /secret-route'], crons: [] } },
    ...(o.facadeDegraded ? { degraded: true, reason: undefined } : {}),
  }));
  const service = new BlastService({
    repo: {
      getPull: async () => (o.pull === false ? undefined : { repoId: 'r1' }),
      getPrFiles: async () => [{ path: 'src/a.ts' }],
    },
    repoIntel: { getIndexState: async () => ({ lastIndexedSha: 'sha1', ...state }), getBlastRadius },
    indexEnabled: o.indexEnabled ?? true,
  });
  const info = vi.fn();
  return { service, getBlastRadius, info, log: { info } };
}

describe('toPrBlast', () => {
  it('groups a flat caller list per symbol, ordered by rank, callerless symbols last', () => {
    const r = PrBlast.parse(
      toPrBlast(
        {
          changedSymbols: [
            { name: 'quiet', file: 'src/q.ts', kind: 'function' },
            { name: 'low', file: 'src/l.ts', kind: 'function' },
            { name: 'busy', file: 'src/b.ts', kind: 'function' },
          ],
          callers: [
            caller('src/r.ts', 'busy', 3, 0.5),
            caller('src/r.ts', 'busy', 9, 0.5),
            caller('src/s.ts', 'low', 1, 0.1),
          ],
          factsByFile: { 'src/r.ts': { endpoints: ['GET /x'], crons: ['0 * * * *'] } },
        },
        opts,
      ),
    );
    expect(r.downstream.map((d) => [d.symbol, d.callers_total])).toEqual([['busy', 2], ['low', 1], ['quiet', 0]]);
    expect(r.downstream[0]).toMatchObject({ endpoints_affected: ['GET /x'], crons_affected: ['0 * * * *'] });
    expect(r.summary).toBe('3 changed symbols, 3 callers.');
    expect(r.degraded).toBe(false);
  });

  it('drops callers from the declaring file and merges same-named symbols', () => {
    const r = toPrBlast(
      {
        changedSymbols: [
          { name: 'run', file: 'src/a.ts', kind: 'function' },
          { name: 'run', file: 'src/b.ts', kind: 'function' },
        ],
        callers: [caller('src/a.ts', 'run'), caller('src/c.ts', 'run')],
      },
      opts,
    );
    expect(r.changed_symbols).toHaveLength(2);
    expect(r.downstream).toHaveLength(1);
    expect(r.downstream[0]!.callers.map((c) => c.file)).toEqual(['src/c.ts']);
  });

  it('caps listed callers but keeps exact totals and the endpoints of capped ones', () => {
    const callers = Array.from({ length: 25 }, (_, i) => caller(`src/c${String(i).padStart(2, '0')}.ts`, 'a', 1, 25 - i));
    const r = toPrBlast(
      {
        changedSymbols: [{ name: 'a', file: 'src/a.ts', kind: 'function' }],
        callers,
        factsByFile: { 'src/c24.ts': { endpoints: ['POST /last'], crons: [] } },
      },
      opts,
    );
    expect(r.downstream[0]!.callers).toHaveLength(20);
    expect(r.downstream[0]!.callers_total).toBe(25);
    expect(r.downstream[0]!.endpoints_affected).toEqual(['POST /last']);
    expect(r.file_facts).toEqual([]); // c24 is not among the shown callers
  });

  it('lists file_facts once per file, only for files with endpoints or crons', () => {
    const r = toPrBlast(
      {
        changedSymbols: [
          { name: 'a', file: 'src/a.ts', kind: 'function' },
          { name: 'b', file: 'src/a.ts', kind: 'function' },
        ],
        callers: [caller('src/r.ts', 'a'), caller('src/r.ts', 'b'), caller('src/plain.ts', 'a')],
        factsByFile: {
          'src/r.ts': { endpoints: ['GET /x'], crons: [] },
          'src/plain.ts': { endpoints: [], crons: [] },
        },
      },
      opts,
    );
    expect(r.file_facts).toEqual([{ file: 'src/r.ts', endpoints: ['GET /x'], crons: [] }]);
  });

  it('orders by rank, not by input order or caller count', () => {
    const r = toPrBlast(
      {
        changedSymbols: [
          { name: 'many', file: 'src/m.ts', kind: 'function' },
          { name: 'top', file: 'src/t.ts', kind: 'function' },
        ],
        callers: [
          caller('src/1.ts', 'many', 1, 0.1),
          caller('src/2.ts', 'many', 1, 0.3),
          caller('src/3.ts', 'many', 1, 0.2),
          caller('src/4.ts', 'top', 1, 0.9),
        ],
      },
      { ...opts, maxCallersPerSymbol: 2 },
    );
    expect(r.downstream.map((d) => d.symbol)).toEqual(['top', 'many']);
    expect(r.downstream[1]!.callers.map((c) => c.file)).toEqual(['src/2.ts', 'src/3.ts']);
  });

  it('keeps test files as callers but ignores the requests they send as endpoints', () => {
    const r = toPrBlast(
      {
        changedSymbols: [{ name: 'a', file: 'src/a.ts', kind: 'function' }],
        callers: [caller('src/r.ts', 'a'), caller('test/r.it.test.ts', 'a')],
        factsByFile: {
          'src/r.ts': { endpoints: ['GET /x/:id'], crons: [] },
          'test/r.it.test.ts': { endpoints: ['GET /x/${id}'], crons: [] },
        },
      },
      opts,
    );
    expect(r.downstream[0]!.callers_total).toBe(2);
    expect(r.downstream[0]!.endpoints_affected).toEqual(['GET /x/:id']);
    expect(r.file_facts.map((f) => f.file)).toEqual(['src/r.ts']);
  });

  it('says so when the changed files have no symbols', () => {
    expect(toPrBlast({ changedSymbols: [], callers: [] }, opts).summary).toBe(NO_SYMBOLS);
  });

  it('marks a partial index degraded, keeps callers and warns the list may be short', () => {
    const r = toPrBlast(
      { changedSymbols: [{ name: 'a', file: 'src/a.ts', kind: 'function' }], callers: [caller('src/b.ts', 'a')] },
      { ...opts, reason: 'index_partial' },
    );
    expect(r).toMatchObject({ degraded: true, reason: 'index_partial' });
    expect(r.downstream[0]!.callers).toHaveLength(1);
    expect(r.summary).toContain('incomplete');
  });
});

describe('blastReason', () => {
  it.each([
    [true, 'full', undefined, null],
    [true, 'partial', undefined, 'index_partial'],
    [true, 'failed', undefined, 'index_failed'],
    [true, 'failed', 'repo_too_large', 'repo_too_large'],
    [true, 'degraded', undefined, 'no_data'],
    [false, 'full', undefined, 'flag_off'],
  ] as const)('enabled=%s status=%s reason=%s -> %s', (enabled, status, degradedReason, expected) => {
    expect(blastReason(enabled, { status, degradedReason })).toBe(expected);
  });
});

describe('BlastService', () => {
  it('asks the index for every caller and reports the indexed sha', async () => {
    const { service, getBlastRadius, log } = makeService({ status: 'full' });
    const r = await service.get('ws', 'pr', log);
    expect(getBlastRadius).toHaveBeenCalledWith('r1', ['src/a.ts'], { maxCallers: Infinity });
    expect(r.downstream[0]!.callers).toEqual([{ name: 'fn', file: 'src/b.ts', line: 1 }]);
    expect(r).toMatchObject({ degraded: false, reason: null, indexed_sha: 'sha1' });
  });

  it('partial index: degraded with index_partial, callers still returned', async () => {
    const { service, log } = makeService({ status: 'partial' });
    const r = await service.get('ws', 'pr', log);
    expect(r).toMatchObject({ degraded: true, reason: 'index_partial' });
    expect(r.downstream[0]!.callers_total).toBe(1);
  });

  it.each([
    ['flag_off', { status: 'full' }, false],
    ['index_failed', { status: 'failed' }, true],
    ['no_data', { status: 'degraded' }, true],
  ] as const)('%s: empty, own text, facade not called', async (reason, state, indexEnabled) => {
    const { service, getBlastRadius, log } = makeService(state, { indexEnabled });
    const r = await service.get('ws', 'pr', log);
    expect(r).toMatchObject({ degraded: true, reason, downstream: [], changed_symbols: [], summary: REASON_SUMMARY[reason] });
    expect(getBlastRadius).not.toHaveBeenCalled();
  });

  it('a facade that went degraded yields an empty map with no_data', async () => {
    const { service, log } = makeService({ status: 'full' }, { facadeDegraded: true });
    expect(await service.get('ws', 'pr', log)).toMatchObject({ degraded: true, reason: 'no_data', downstream: [] });
  });

  it('404s for a PR outside the workspace', async () => {
    const { service, log } = makeService({ status: 'full' }, { pull: false });
    await expect(service.get('ws', 'pr', log)).rejects.toThrow('Pull request not found');
  });

  it('writes exactly one log record, without symbol names, paths or endpoints', async () => {
    const { service, info, log } = makeService(
      { status: 'full' },
      { callers: [caller('src/secret-caller.ts', 'a')] },
    );
    await service.get('ws', 'pr', log);
    expect(info).toHaveBeenCalledTimes(1);
    const [fields] = info.mock.calls[0]!;
    expect(fields).toMatchObject({ event: 'blast_radius', pr_id: 'pr', index_read: true, callers: 1, symbols: 1, endpoints: 1 });
    const json = JSON.stringify(fields);
    expect(json).not.toContain('secret-caller');
    expect(json).not.toContain('secret-route');
    expect(json).not.toContain('src/a.ts');
    expect(json).not.toContain('"a"');
  });
});
