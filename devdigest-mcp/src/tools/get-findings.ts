import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import type { ToolDeps } from '../api.js';
import { ToolError } from '../errors.js';
import { resolveAgent, resolvePull, resolveRepo, resolveReviewedRepo } from '../http/resolve.js';
import { loadRunResult, RunResultSchema } from '../run-result.js';
import { handle, prArg, prIdOf, READ_OPEN_WORLD } from './common.js';

const InputSchema = z.object({
  pr: prArg,
  repo: z
    .string()
    .optional()
    .describe('Repository as owner/name or a short name. Needed only when several repositories have this PR number.'),
  agent: z.string().optional().describe('Agent name or id from list_agents. Omit to read the latest run of any agent.'),
});

export function registerGetFindings(server: McpServer, deps: ToolDeps): void {
  server.registerTool(
    'get_findings',
    {
      description:
        'Read the verdict and findings of a review that already ran on a pull request: the latest run, or the latest run of one agent. Use it when the user asks what a review found; it never starts one (use run_agent_on_pr for that).',
      inputSchema: InputSchema,
      outputSchema: RunResultSchema,
      annotations: READ_OPEN_WORLD,
    },
    async (args) =>
      handle(deps.log, async () => {
        // Forms send an empty string for a field left blank.
        const repoName = args.repo?.trim();
        const agentName = args.agent?.trim();
        const found = repoName ? await resolveRepo(deps.api, repoName) : await resolveReviewedRepo(deps.api, args.pr);
        const agent = agentName ? await resolveAgent(deps.api, agentName) : undefined;
        const pull = await resolvePull(deps.api, found, args.pr);
        const prId = prIdOf(pull, found.full_name, args.pr);

        // Newest first.
        const runs = (await deps.api.listRuns(prId)).filter((r) => !agent || r.agent_id === agent.id);
        const run = runs[0];
        if (!run) {
          const by = agent ? ` of agent "${agent.name}"` : '';
          throw new ToolError(`No runs${by} for ${found.full_name} PR ${args.pr}. Start one with run_agent_on_pr.`);
        }

        const ref = { repo: found.full_name, pr: args.pr, prId };
        try {
          return await loadRunResult(deps.api, ref, run);
        } catch (err) {
          // The latest run failed or was cancelled: an older result is still useful, if it says so.
          const earlier = runs.find((r) => r.status === 'done');
          if (!(err instanceof ToolError) || !earlier) throw err;
          const result = await loadRunResult(deps.api, ref, earlier);
          const note = `This is an older run. The latest one gave no result: ${err.message}`;
          return { ...result, hint: result.hint ? `${note} ${result.hint}` : note };
        }
      }),
  );
}
