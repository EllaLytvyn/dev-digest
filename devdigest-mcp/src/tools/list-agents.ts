import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import type { ToolDeps } from '../api.js';
import { compactAgent } from '../format.js';
import { handle, READ_LOCAL } from './common.js';

const OutputSchema = z.object({
  agents: z.array(
    z.object({ id: z.string(), name: z.string(), description: z.string(), model: z.string(), enabled: z.boolean() }),
  ),
  hint: z.string().optional(),
});

export function registerListAgents(server: McpServer, deps: ToolDeps): void {
  server.registerTool(
    'list_agents',
    {
      description:
        'List the DevDigest review agents: id, name, what each one checks, model, enabled. Call it to get a valid `agent` for run_agent_on_pr or get_findings.',
      inputSchema: z.object({}),
      outputSchema: OutputSchema,
      annotations: READ_LOCAL,
    },
    async () =>
      handle(deps.log, async () => {
        const agents = (await deps.api.listAgents()).map(compactAgent);
        return {
          agents,
          ...(agents.length === 0 ? { hint: 'DevDigest has no agents yet. Create one in the web app.' } : {}),
        };
      }),
  );
}
