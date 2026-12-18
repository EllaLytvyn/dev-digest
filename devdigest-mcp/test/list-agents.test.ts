import { describe, expect, it } from 'vitest';
import { registerListAgents } from '../src/tools/list-agents.js';
import { connect } from './helpers/connect.js';
import { agent } from './helpers/fake-api.js';

describe('list_agents', () => {
  it('returns every agent, disabled ones too, and never the system prompt', async () => {
    const c = await connect(registerListAgents, {
      'GET /agents': {
        json: [agent(), agent({ id: 'agent-2', name: 'Perf', enabled: false, description: 'x'.repeat(400) })],
      },
    });
    const res = await c.client.callTool({ name: 'list_agents', arguments: {} });
    const text = JSON.stringify(res);
    expect(text).not.toContain('SECRET');
    expect(text).not.toContain('system_prompt');
    expect(res.isError).toBeFalsy();
    const agents = (res.structuredContent as { agents: { enabled: boolean; description: string }[] }).agents;
    expect(agents.map((a) => a.enabled)).toEqual([true, false]);
    expect(agents[1]?.description.length).toBeLessThanOrEqual(160);
    await c.close();
  });
});
