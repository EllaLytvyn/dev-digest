import type { BlastDegradedReason, BlastFileFacts, PrBlast, PrBlastImpact } from '@devdigest/shared';
import { classifyFile } from '../smart-diff/classify.js';

/** The slice of the repo-intel blast result this module reads. */
export interface BlastInput {
  changedSymbols: { name: string; file: string; kind: string }[];
  callers: { file: string; symbol: string; viaSymbol: string; line: number; rank: number }[];
  factsByFile?: Record<string, { endpoints: string[]; crons: string[] }>;
}

/** The slice of the persisted index state this module reads. */
export interface BlastIndexState {
  status: string;
  degradedReason?: BlastDegradedReason | undefined;
}

export const NO_SYMBOLS = 'No indexed symbols in the changed files.';
export const PARTIAL_NOTE = ' The index is incomplete, so there may be more callers than shown.';

/** What the card says when there is no usable index; one text per reason. */
export const REASON_SUMMARY: Record<BlastDegradedReason, string> = {
  flag_off: 'Repository indexing is switched off, so the blast radius is unknown.',
  index_failed: 'The repository index failed to build, so the blast radius is unknown.',
  index_partial: 'The repository index is incomplete, so the blast radius may be missing callers.',
  repo_too_large: 'The repository is too large to index, so the blast radius is unknown.',
  no_data: 'This repository is not indexed yet, so the blast radius is unknown.',
};

/** Why the blast radius is missing or incomplete; `null` = the index is complete. */
export function blastReason(indexEnabled: boolean, state: BlastIndexState): BlastDegradedReason | null {
  if (!indexEnabled) return 'flag_off';
  switch (state.status) {
    case 'full':
      return null;
    case 'partial':
      return 'index_partial';
    case 'failed':
      return state.degradedReason ?? 'index_failed';
    default:
      return state.degradedReason ?? 'no_data';
  }
}

/** Can the facade be asked for callers? A partial index still yields (possibly short) data. */
export const isReadable = (reason: BlastDegradedReason | null): boolean =>
  reason === null || reason === 'index_partial';

/** Nothing to show; `reason` says why. */
export function emptyPrBlast(reason: BlastDegradedReason, indexedSha: string | null): PrBlast {
  return {
    changed_symbols: [],
    downstream: [],
    file_facts: [],
    summary: REASON_SUMMARY[reason],
    degraded: true,
    reason,
    indexed_sha: indexedSha,
  };
}

interface ToPrBlastOpts {
  reason: BlastDegradedReason | null;
  indexedSha: string | null;
  maxCallersPerSymbol: number;
}

/**
 * One `downstream` entry per changed symbol NAME. The index links callers to a name, so same-named
 * symbols from two files share an entry. Totals, endpoints and crons cover every caller; only the
 * listed callers are capped (highest rank first).
 */
export function toPrBlast(result: BlastInput, opts: ToPrBlastOpts): PrBlast {
  const { reason, indexedSha, maxCallersPerSymbol } = opts;
  const base = { degraded: reason !== null, reason, indexed_sha: indexedSha };
  if (result.changedSymbols.length === 0) {
    return { changed_symbols: [], downstream: [], file_facts: [], summary: NO_SYMBOLS, ...base };
  }

  const declFiles = new Map<string, Set<string>>();
  for (const s of result.changedSymbols) {
    const files = declFiles.get(s.name);
    if (files) files.add(s.file);
    else declFiles.set(s.name, new Set([s.file]));
  }

  const callersByName = new Map<string, BlastInput['callers']>();
  for (const c of result.callers) {
    if (declFiles.get(c.viaSymbol)?.has(c.file)) continue; // the declaring file does not call itself
    const list = callersByName.get(c.viaSymbol);
    if (list) list.push(c);
    else callersByName.set(c.viaSymbol, [c]);
  }

  // Requests a test sends look like route declarations to the indexer, so test files expose nothing.
  const factsOf = (file: string) =>
    classifyFile(file) === 'tests' ? undefined : result.factsByFile?.[file];
  const shownFiles = new Set<string>();
  const ranked: { impact: PrBlastImpact; maxRank: number }[] = [...declFiles.keys()].map((symbol) => {
    const all = [...(callersByName.get(symbol) ?? [])].sort(
      (a, b) => b.rank - a.rank || a.file.localeCompare(b.file) || a.line - b.line,
    );
    const facts = [...new Set(all.map((c) => c.file))].flatMap((f) => factsOf(f) ?? []);
    const shown = all.slice(0, maxCallersPerSymbol);
    for (const c of shown) shownFiles.add(c.file);
    return {
      maxRank: all[0]?.rank ?? 0,
      impact: {
        symbol,
        callers: shown.map((c) => ({ name: c.symbol, file: c.file, line: c.line })),
        callers_total: all.length,
        endpoints_affected: [...new Set(facts.flatMap((f) => f.endpoints))],
        crons_affected: [...new Set(facts.flatMap((f) => f.crons))],
      },
    };
  });

  ranked.sort((a, b) => {
    const aHas = a.impact.callers_total > 0;
    const bHas = b.impact.callers_total > 0;
    if (aHas !== bHas) return aHas ? -1 : 1;
    return (
      b.maxRank - a.maxRank ||
      b.impact.callers_total - a.impact.callers_total ||
      a.impact.symbol.localeCompare(b.impact.symbol)
    );
  });

  const file_facts: BlastFileFacts[] = [...shownFiles].sort().flatMap((file) => {
    const f = factsOf(file);
    return f && (f.endpoints.length > 0 || f.crons.length > 0)
      ? [{ file, endpoints: [...f.endpoints], crons: [...f.crons] }]
      : [];
  });

  const downstream = ranked.map((r) => r.impact);
  const totalCallers = downstream.reduce((n, d) => n + d.callers_total, 0);
  const summary =
    `${downstream.length} changed symbols, ${totalCallers} callers.` +
    (reason === 'index_partial' ? PARTIAL_NOTE : '');

  return {
    changed_symbols: result.changedSymbols.map(({ name, file, kind }) => ({ name, file, kind })),
    downstream,
    file_facts,
    summary,
    ...base,
  };
}
