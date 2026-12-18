import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import type { ToolDeps } from '../api.js';
import { resolvePull, resolveRepo } from '../http/resolve.js';
import { handle, prArg, prIdOf, READ_OPEN_WORLD, repoArg } from './common.js';

const MAX_SYMBOLS = 10;
const MAX_CALLERS = 5;
const MAX_LIST = 20;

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
    }),
  ),
  endpoints: z.array(z.string()),
  crons: z.array(z.string()),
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
        const callersTotal = blast.downstream.reduce((n, d) => n + d.callers.length, 0);

        const hint =
          blast.changed_symbols.length === 0
            ? 'No changed symbols were found. The repository may not be indexed yet, or the PR changes no code symbols.'
            : undefined;

        return {
          repo: found.full_name,
          pr,
          summary: blast.summary,
          totals: {
            changed_symbols: blast.changed_symbols.length,
            callers: callersTotal,
            endpoints: endpoints.length,
            crons: crons.length,
          },
          symbols: blast.downstream.slice(0, MAX_SYMBOLS).map((d) => ({
            symbol: d.symbol,
            callers_total: d.callers.length,
            callers: d.callers.slice(0, MAX_CALLERS).map((c) => ({ name: c.name, file: c.file, line: c.line })),
          })),
          endpoints: endpoints.slice(0, MAX_LIST),
          crons: crons.slice(0, MAX_LIST),
          ...(hint ? { hint } : {}),
        };
      }),
  );
}
