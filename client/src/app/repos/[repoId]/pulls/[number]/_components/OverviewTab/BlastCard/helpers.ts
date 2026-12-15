import type { PrBlast, PrBlastImpact } from "@devdigest/shared";
import { githubBlobUrl } from "@/lib/github-urls";

export interface BlastTotals {
  symbols: number;
  callers: number;
  endpoints: number;
  crons: number;
}

export function blastTotals(blast: PrBlast): BlastTotals {
  const { downstream } = blast;
  return {
    symbols: downstream.length,
    callers: downstream.reduce((n, d) => n + d.callers_total, 0),
    endpoints: new Set(downstream.flatMap((d) => d.endpoints_affected)).size,
    crons: new Set(downstream.flatMap((d) => d.crons_affected)).size,
  };
}

/** `name()` for callables, the bare name for everything else (class, const, type). */
export function symbolLabel(name: string, kind: string | undefined): string {
  return kind === "function" || kind === "method" ? `${name}()` : name;
}

/**
 * Link to a caller. Lines are valid at the indexed commit, never at the PR head,
 * so without a sha (or repo name) there is no link at all.
 */
export function callerUrl(
  repoFullName: string | null,
  indexedSha: string | null,
  file: string,
  line: number,
): string | null {
  if (!repoFullName || !indexedSha) return null;
  return githubBlobUrl(repoFullName, indexedSha, file, line);
}

/** Nothing to add when the caller is named after its file (`BlogCard.jsx` → `BlogCard`): the path says it. */
export function callerName(name: string, file: string): string | null {
  const base = file.slice(file.lastIndexOf("/") + 1);
  return name === base || name === base.replace(/\.[^.]+$/, "") ? null : name;
}

/** Symbols with callers first (server order is kept), the rest are folded into one group. */
export function splitSymbols(downstream: PrBlastImpact[]): {
  withCallers: PrBlastImpact[];
  withoutCallers: PrBlastImpact[];
} {
  return {
    withCallers: downstream.filter((d) => d.callers_total > 0),
    withoutCallers: downstream.filter((d) => d.callers_total === 0),
  };
}

export function definedIn(blast: PrBlast, symbol: string): { files: string; kind: string | undefined } {
  const matches = blast.changed_symbols.filter((c) => c.name === symbol);
  return { files: matches.map((c) => c.file).join(", "), kind: matches[0]?.kind };
}
