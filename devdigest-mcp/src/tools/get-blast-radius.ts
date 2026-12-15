import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import type { ToolDeps } from '../api.js';
import { resolvePull, resolveRepo } from '../http/resolve.js';
import { orNull } from '../run-result.js';
import { handle, prArg, prIdOf, READ_OPEN_WORLD, repoArg } from './common.js';

const MAX_SYMBOLS = 10;
const MAX_CALLERS = 5;
const MAX_LIST = 20;
const MAX_SYMBOL_FACTS = 5;

const OutputSchema = z.object({
  repo: z.string(),
  pr: z.number(),
  summary: z.string(),
  totals: z.object({ changed_symbols: z.number(), callers: z.number(), endpoints: z.number(), crons: z.number() }),
  symbols: z.array(
    z.object({
      symbol: z.string(),
      callers_total: z.number(),
      callers: z.array(z.object({ name: z.string(), file: z.string(), line: z.number() })),
      endpoints: z.array(z.string()),
      crons: z.array(z.string()),
    }),
  ),
  endpoints: z.array(z.string()),
  crons: z.array(z.string()),
  degraded: z.boolean(),
  reason: orNull(z.string(), 'Why the index is missing or incomplete; null when it is complete.'),
  indexed_sha: orNull(z.string(), 'Commit the caller lines belong to; null when not indexed.'),
  truncated: z.boolean(),
  hint: z.string().optional(),
});

const unique = (items: string[]): string[] => [...new Set(items)];

export function registerGetBlastRadius(server: McpServer, deps: ToolDeps): void {
  server.registerTool(
    'get_blast_radius',
    {
      description:
        'Show what a pull request can affect: changed symbols, their callers, endpoints and cron jobs, from the DevDigest code index. Use it to judge risk or choose what to test; for review findings use get_findings.',
      inputSchema: z.object({ repo: repoArg, pr: prArg }),
      outputSchema: OutputSchema,
      annotations: READ_OPEN_WORLD,
    },
    async ({ repo, pr }) =>
      handle(deps.log, async () => {
        const found = await resolveRepo(deps.api, repo);
        const pull = await resolvePull(deps.api, found, pr);
        // Loads the PR files first: without them the blast query reports "No indexed symbols".
        const prId = prIdOf(pull, found.full_name, pr);
        await deps.api.getPull(prId);
        const blast = await deps.api.getBlast(prId);

        const endpoints = unique(blast.downstream.flatMap((d) => d.endpoints_affected));
        const crons = unique(blast.downstream.flatMap((d) => d.crons_affected));
        const callersTotal = blast.downstream.reduce((n, d) => n + d.callers_total, 0);

        const shownSymbols = blast.downstream.slice(0, MAX_SYMBOLS);
        const truncations: string[] = [];
        if (blast.downstream.length > shownSymbols.length) {
          truncations.push(`symbols ${shownSymbols.length} of ${blast.downstream.length}`);
        }
        const shownCallers = shownSymbols.reduce((n, d) => n + Math.min(d.callers.length, MAX_CALLERS), 0);
        const callersOfShown = shownSymbols.reduce((n, d) => n + d.callers_total, 0);
        if (shownCallers < callersOfShown) truncations.push(`callers ${shownCallers} of ${callersOfShown} for the listed symbols`);
        if (endpoints.length > MAX_LIST) truncations.push(`endpoints ${MAX_LIST} of ${endpoints.length}`);
        if (crons.length > MAX_LIST) truncations.push(`crons ${MAX_LIST} of ${crons.length}`);
        const factsCut = shownSymbols.some(
          (d) => d.endpoints_affected.length > MAX_SYMBOL_FACTS || d.crons_affected.length > MAX_SYMBOL_FACTS,
        );
        if (factsCut) truncations.push(`per-symbol endpoints and crons capped at ${MAX_SYMBOL_FACTS}`);
        const truncated = truncations.length > 0;

        const hints: string[] = [];
        if (blast.reason === 'index_partial') {
          hints.push('The index is partial: there may be more callers than shown.');
        } else if (blast.reason === 'flag_off') {
          hints.push('Code indexing is turned off, so no blast radius is available.');
        } else if (blast.reason) {
          hints.push(
            `The blast radius is unknown (${blast.reason}): press Resync on the PR card in DevDigest and retry.`,
          );
        } else if (blast.downstream.length === 0) {
          hints.push('This PR does not change any indexed symbols.');
        }
        if (truncated) hints.push(`Output is truncated (shown of total): ${truncations.join(', ')}.`);

        return {
          repo: found.full_name,
          pr,
          summary: blast.summary,
          totals: {
            changed_symbols: blast.downstream.length,
            callers: callersTotal,
            endpoints: endpoints.length,
            crons: crons.length,
          },
          symbols: shownSymbols.map((d) => ({
            symbol: d.symbol,
            callers_total: d.callers_total,
            callers: d.callers.slice(0, MAX_CALLERS).map((c) => ({ name: c.name, file: c.file, line: c.line })),
            endpoints: d.endpoints_affected.slice(0, MAX_SYMBOL_FACTS),
            crons: d.crons_affected.slice(0, MAX_SYMBOL_FACTS),
          })),
          endpoints: endpoints.slice(0, MAX_LIST),
          crons: crons.slice(0, MAX_LIST),
          degraded: blast.degraded,
          reason: blast.reason,
          indexed_sha: blast.indexed_sha,
          truncated,
          ...(hints.length > 0 ? { hint: hints.join(' ') } : {}),
        };
      }),
  );
}
