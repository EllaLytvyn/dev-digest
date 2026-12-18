import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import type { ToolDeps } from '../api.js';
import { compactConvention } from '../format.js';
import { resolveRepo } from '../http/resolve.js';
import { handle, READ_LOCAL, repoArg } from './common.js';

const MAX_CONVENTIONS = 50;

const OutputSchema = z.object({
  repo: z.string(),
  total: z.number().describe('All accepted conventions for the repository.'),
  conventions: z
    .array(
    z.object({
      rule: z.string(),
      category: z.string().optional(),
      file: z.string(),
      line: z.number().optional(),
      confidence: z.number(),
    }),
    )
    .describe('At most 50, highest confidence first; hint says when more exist.'),
  hint: z.string().optional(),
});

export function registerGetConventions(server: McpServer, deps: ToolDeps): void {
  server.registerTool(
    'get_conventions',
    {
      description:
        'Get the coding conventions people accepted for a repository in DevDigest, each with the code location that shows it. Use it before writing or reviewing code in that repository.',
      inputSchema: z.object({ repo: repoArg }),
      outputSchema: OutputSchema,
      annotations: READ_LOCAL,
    },
    async ({ repo }) =>
      handle(deps.log, async () => {
        const found = await resolveRepo(deps.api, repo);
        const view = await deps.api.getConventions(found.id);
        // Array.prototype.sort is stable, so ties keep the API order.
        const accepted = view.candidates.filter((c) => c.accepted === true).sort((a, b) => b.confidence - a.confidence);
        const shown = accepted.slice(0, MAX_CONVENTIONS).map(compactConvention);

        let hint: string | undefined;
        if (accepted.length > shown.length) {
          hint = `Showing the first ${shown.length} of ${accepted.length} accepted conventions.`;
        } else if (accepted.length === 0) {
          const pending = view.candidates.filter((c) => !c.accepted && !c.rejected).length;
          if (view.scan === null) {
            hint = `${found.full_name} has not been scanned for conventions yet. Run the convention scan in the DevDigest web app, then accept the rules worth keeping.`;
          } else if (pending > 0) {
            hint = `${pending} suggested conventions are waiting for a decision. Accept or reject them in the DevDigest web app.`;
          } else {
            hint = `No conventions have been accepted for ${found.full_name}.`;
          }
        }
        return { repo: found.full_name, total: accepted.length, conventions: shown, ...(hint ? { hint } : {}) };
      }),
  );
}
