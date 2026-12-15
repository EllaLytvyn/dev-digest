import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import type { ToolDeps } from '../api.js';
import { ToolError } from '../errors.js';
import { resolveAgent, resolvePull, resolveRepo } from '../http/resolve.js';
import { DEFAULT_LIMIT, loadRunResult, MAX_LIMIT, RunResultSchema, SeveritySchema } from '../run-result.js';
import { handle, prArg, prIdOf, READ_OPEN_WORLD, repoArg } from './common.js';

const InputSchema = z.object({
  repo: repoArg,
  pr: prArg,
  agent: z.string().optional().describe('Agent name or id from list_agents. Omit to read the latest run of any agent.'),
  run_id: z.string().optional().describe('Run id from an earlier result. Omit to read the latest run.'),
  min_severity: SeveritySchema
    .optional()
    .describe('Show only findings at this severity or worse. Counts still cover all findings.'),
  response_format: z
    .enum(['concise', 'detailed'])
    .default('concise')
    .describe('concise: severity, category, title, location, short rationale and suggestion. detailed adds id, confidence, end_line, full texts.'),
  limit: z.coerce.number().int().min(1).max(MAX_LIMIT).default(DEFAULT_LIMIT).describe('Findings per page, 1 to 50.'),
  offset: z.coerce.number().int().min(0).default(0).describe('Findings to skip, for the next page.'),
});

export function registerGetFindings(server: McpServer, deps: ToolDeps): void {
  server.registerTool(
    'get_findings',
    {
      description:
        'Read the verdict and findings of a review that already ran on a pull request: the latest run, or the one chosen by agent or run_id. Use it when the user asks what a review found; it never starts one (use run_agent_on_pr for that).',
      inputSchema: InputSchema,
      outputSchema: RunResultSchema,
      annotations: READ_OPEN_WORLD,
    },
    async (args) =>
      handle(deps.log, async () => {
        const found = await resolveRepo(deps.api, args.repo);
        const agent = args.agent ? await resolveAgent(deps.api, args.agent) : undefined;
        const pull = await resolvePull(deps.api, found, args.pr);

        const prId = prIdOf(pull, found.full_name, args.pr);
        // Newest first.
        const runs = await deps.api.listRuns(prId);
        const matching = runs.filter((r) => (!agent || r.agent_id === agent.id) && (!args.run_id || r.run_id === args.run_id));
        const run = matching[0];
        if (!run) {
          if (args.run_id && !runs.some((r) => r.run_id === args.run_id)) {
            throw new ToolError(
              `Run ${args.run_id} is not a run of ${found.full_name} PR ${args.pr}. Omit run_id to read the latest one.`,
            );
          }
          throw new ToolError(`No runs for ${found.full_name} PR ${args.pr}. Start one with run_agent_on_pr.`);
        }

        const ref = { repo: found.full_name, pr: args.pr, prId };
        try {
          return await loadRunResult(deps.api, ref, run, {
            minSeverity: args.min_severity,
            limit: args.limit,
            offset: args.offset,
            format: args.response_format,
          });
        } catch (err) {
          const earlier = matching.find((r) => r.status === 'done');
          if (err instanceof ToolError && earlier && !args.run_id) {
            throw new ToolError(
              `${err.message} An older run finished: call get_findings with repo "${found.full_name}", pr ${args.pr}, run_id "${earlier.run_id}".`,
            );
          }
          throw err;
        }
      }),
  );
}
