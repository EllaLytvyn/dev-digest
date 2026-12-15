import type { BlastRadius, DownstreamImpact } from '@devdigest/shared';

/** The slice of the repo-intel blast result this module reads. */
export interface BlastInput {
  changedSymbols: { name: string; file: string; kind: string }[];
  callers: { file: string; symbol: string; viaSymbol: string; line: number }[];
  factsByFile?: Record<string, { endpoints: string[]; crons: string[] }>;
}

export const NOT_INDEXED = 'This repository is not indexed yet, so the blast radius is unknown.';
export const NO_SYMBOLS = 'No indexed symbols in the changed files.';

/** Nothing to show; `summary` says why. */
export function emptyBlast(summary: string): BlastRadius {
  return { changed_symbols: [], downstream: [], summary };
}

/**
 * One `downstream` entry per changed symbol NAME, most-called first. The index links callers to a
 * name, so same-named symbols from two files share an entry instead of each claiming the callers.
 */
export function toBlastRadius(result: BlastInput): BlastRadius {
  if (result.changedSymbols.length === 0) return emptyBlast(NO_SYMBOLS);

  const callersByName = new Map<string, BlastInput['callers']>();
  for (const c of result.callers) {
    const list = callersByName.get(c.viaSymbol);
    if (list) list.push(c);
    else callersByName.set(c.viaSymbol, [c]);
  }

  const names = [...new Set(result.changedSymbols.map((s) => s.name))];
  const downstream: DownstreamImpact[] = names.map((symbol) => {
    const callers = callersByName.get(symbol) ?? [];
    const facts = [...new Set(callers.map((c) => c.file))].flatMap((f) => result.factsByFile?.[f] ?? []);
    return {
      symbol,
      callers: callers.map((c) => ({ name: c.symbol, file: c.file, line: c.line })),
      endpoints_affected: [...new Set(facts.flatMap((f) => f.endpoints))],
      crons_affected: [...new Set(facts.flatMap((f) => f.crons))],
    };
  });
  downstream.sort((a, b) => b.callers.length - a.callers.length || a.symbol.localeCompare(b.symbol));

  return {
    changed_symbols: result.changedSymbols.map(({ name, file, kind }) => ({ name, file, kind })),
    downstream,
    summary: `${names.length} changed symbols, ${result.callers.length} callers.`,
  };
}
