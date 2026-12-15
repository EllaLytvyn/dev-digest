import { describe, expect, it, vi } from 'vitest';
import { BlastRadius } from '@devdigest/shared';
import { NO_SYMBOLS, NOT_INDEXED, toBlastRadius } from '../src/modules/blast/helpers.js';
import { BlastService, type BlastServiceDeps } from '../src/modules/blast/service.js';

const caller = (file: string, viaSymbol: string, line = 1) => ({ file, symbol: 'fn', viaSymbol, line });

function makeService(status: string, opts: { pull?: boolean; indexEnabled?: boolean } = {}) {
  const getBlastRadius = vi.fn<BlastServiceDeps['repoIntel']['getBlastRadius']>(async () => ({
    changedSymbols: [{ name: 'a', file: 'src/a.ts', kind: 'function' }],
    callers: [caller('src/b.ts', 'a')],
  }));
  const service = new BlastService({
    repo: {
      getPull: async () => (opts.pull === false ? undefined : { repoId: 'r1' }),
      getPrFiles: async () => [{ path: 'src/a.ts' }],
    },
    repoIntel: { getIndexState: async () => ({ status }), getBlastRadius },
    indexEnabled: opts.indexEnabled ?? true,
  });
  return { service, getBlastRadius };
}

describe('toBlastRadius', () => {
  it('attributes callers and endpoints to their symbol, most-called first', () => {
    const r = BlastRadius.parse(
      toBlastRadius({
        changedSymbols: [
          { name: 'quiet', file: 'src/q.ts', kind: 'function' },
          { name: 'busy', file: 'src/b.ts', kind: 'function' },
        ],
        callers: [caller('src/r.ts', 'busy', 3), caller('src/r.ts', 'busy', 9), caller('src/s.ts', 'busy')],
        factsByFile: { 'src/r.ts': { endpoints: ['GET /x'], crons: ['0 * * * *'] } },
      }),
    );
    expect(r.downstream.map((d) => [d.symbol, d.callers.length])).toEqual([['busy', 3], ['quiet', 0]]);
    expect(r.downstream[0]).toMatchObject({ endpoints_affected: ['GET /x'], crons_affected: ['0 * * * *'] });
    expect(r.downstream[1]!.endpoints_affected).toEqual([]);
  });

  it('merges same-named symbols, so their callers are counted once', () => {
    const r = toBlastRadius({
      changedSymbols: [
        { name: 'run', file: 'src/a.ts', kind: 'function' },
        { name: 'run', file: 'src/b.ts', kind: 'function' },
      ],
      callers: [caller('src/c.ts', 'run')],
    });
    expect(r.changed_symbols).toHaveLength(2);
    expect(r.downstream).toHaveLength(1);
  });

  it('says so when the changed files have no symbols', () => {
    expect(toBlastRadius({ changedSymbols: [], callers: [] }).summary).toBe(NO_SYMBOLS);
  });
});

describe('BlastService', () => {
  it('asks the index for every caller, so the counts are exact', async () => {
    const { service, getBlastRadius } = makeService('full');
    const r = await service.get('ws', 'pr');
    expect(getBlastRadius).toHaveBeenCalledWith('r1', ['src/a.ts'], { maxCallers: Infinity });
    expect(r.downstream[0]!.callers).toEqual([{ name: 'fn', file: 'src/b.ts', line: 1 }]);
  });

  it.each([
    ['degraded index', 'degraded', true],
    ['index switched off', 'full', false],
  ])('%s: reports "not indexed" and never runs the slow fallback', async (_n, status, indexEnabled) => {
    const { service, getBlastRadius } = makeService(status, { indexEnabled });
    expect(await service.get('ws', 'pr')).toEqual({ changed_symbols: [], downstream: [], summary: NOT_INDEXED });
    expect(getBlastRadius).not.toHaveBeenCalled();
  });

  it('404s for a PR outside the workspace', async () => {
    await expect(makeService('full', { pull: false }).service.get('ws', 'pr')).rejects.toThrow('Pull request not found');
  });
});
