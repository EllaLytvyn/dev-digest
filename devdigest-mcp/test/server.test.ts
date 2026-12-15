import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { describe, expect, it } from 'vitest';
import type { ToolDeps } from '../src/api.js';
import { createApiClient } from '../src/http/client.js';
import { createLogger } from '../src/log.js';
import { createServer, INSTRUCTIONS } from '../src/server.js';
import { TEST_CONFIG } from './helpers/connect.js';
import { fakeFetch } from './helpers/fake-api.js';

const DESCRIPTIONS: Record<string, string> = {
  list_agents:
    'List the DevDigest review agents: id, name, what each one checks, model, enabled. Call it to get a valid `agent` for run_agent_on_pr or get_findings.',
  run_agent_on_pr:
    'Start a new paid DevDigest review of a pull request with one agent, wait for it and return its verdict and findings. Call it only when the user asks for a new review. If it is still running when the wait ends, returns status "running" and a run_id to read with get_findings.',
  get_findings:
    'Read the verdict and findings of a review that already ran on a pull request: the latest run, or the one chosen by agent or run_id. Use it when the user asks what a review found; it never starts one (use run_agent_on_pr for that).',
  get_conventions:
    'Get the coding conventions people accepted for a repository in DevDigest, each with the code location that shows it. Use it before writing or reviewing code in that repository.',
  get_blast_radius:
    'Show what a pull request can affect: changed symbols, their callers, endpoints and cron jobs, from the DevDigest code index. Use it to judge risk or choose what to test; for review findings use get_findings.',
};

// readOnly / destructive / idempotent / openWorld, plan §10.
const ANNOTATIONS: Record<string, [boolean, boolean, boolean, boolean]> = {
  list_agents: [true, false, true, false],
  run_agent_on_pr: [false, false, false, true],
  get_findings: [true, false, true, true],
  get_conventions: [true, false, true, false],
  get_blast_radius: [true, false, true, true],
};

async function listTools() {
  const fake = fakeFetch({});
  const deps: ToolDeps = { api: createApiClient(TEST_CONFIG, fake.fetch), config: TEST_CONFIG, log: createLogger(() => {}) };
  const server = createServer(deps);
  const client = new Client({ name: 'test-client', version: '0.0.0' });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
  const { tools } = await client.listTools();
  const instructions = client.getInstructions();
  await client.close();
  await server.close();
  return { tools, instructions };
}

describe('server contract', () => {
  it('exposes exactly five tools with the planned descriptions, annotations and schemas', async () => {
    const { tools } = await listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(Object.keys(DESCRIPTIONS).sort());

    for (const tool of tools) {
      expect(tool.description).toBe(DESCRIPTIONS[tool.name]);
      const a = tool.annotations;
      expect([a?.readOnlyHint, a?.destructiveHint, a?.idempotentHint, a?.openWorldHint]).toEqual(ANNOTATIONS[tool.name]);
      expect(tool.outputSchema, `${tool.name} outputSchema`).toBeTruthy();
      const props = (tool.inputSchema as { properties?: Record<string, { description?: string }> }).properties ?? {};
      for (const [name, p] of Object.entries(props)) expect(p.description, `${tool.name}.${name}`).toBeTruthy();
    }
  });

  it('output schemas: joined_existing_run only on run_agent_on_pr (required); pr is bounded to int4', async () => {
    const { tools } = await listTools();
    const byName = Object.fromEntries(tools.map((t) => [t.name, t]));
    type Schema = { properties?: Record<string, { maximum?: number }>; required?: string[] };
    const out = (n: string) => byName[n]?.outputSchema as Schema;
    expect(out('get_findings').properties).not.toHaveProperty('joined_existing_run');
    expect(out('run_agent_on_pr').properties).toHaveProperty('joined_existing_run');
    expect(out('run_agent_on_pr').required).toContain('joined_existing_run');
    for (const n of ['run_agent_on_pr', 'get_findings', 'get_blast_radius']) {
      expect((byName[n]?.inputSchema as Schema).properties?.pr?.maximum, n).toBe(2147483647);
    }
  });

  it('lists no `type` arrays: clients with a single-type dialect reject them', async () => {
    const { tools } = await listTools();
    const found: string[] = [];
    const walk = (node: unknown, at: string): void => {
      if (node === null || typeof node !== 'object') return;
      for (const [key, value] of Object.entries(node)) {
        if (key === 'type' && Array.isArray(value)) found.push(at);
        walk(value, `${at}.${key}`);
      }
    };
    for (const tool of tools) {
      walk(tool.inputSchema, `${tool.name}.input`);
      walk(tool.outputSchema, `${tool.name}.output`);
    }
    expect(found).toEqual([]);
  });

  it('stays inside the context budget', async () => {
    const { tools, instructions } = await listTools();
    expect(INSTRUCTIONS.length).toBeLessThanOrEqual(600);
    expect(instructions).toBe(INSTRUCTIONS);
    const withoutOutput = tools.map(({ outputSchema: _omit, ...rest }) => rest);
    expect(JSON.stringify(withoutOutput).length).toBeLessThanOrEqual(5000);
  });
});
