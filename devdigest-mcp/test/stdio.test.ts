import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createServer as createNetServer } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const mcp = JSON.parse(readFileSync(path.join(REPO_ROOT, '.mcp.json'), 'utf8')) as {
  mcpServers: { devdigest: { command: string; args: string[]; env: Record<string, string> } };
};
const entry = mcp.mcpServers.devdigest;

/** A loopback port nobody listens on: opened on 0, then closed. */
async function freePort(): Promise<number> {
  const srv = createNetServer();
  await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const { port } = srv.address() as { port: number };
  await new Promise<void>((resolve) => srv.close(() => resolve()));
  return port;
}

const childEnv = (apiUrl: string) => ({
  ...(process.env as Record<string, string>),
  ...entry.env,
  CLAUDE_PROJECT_DIR: REPO_ROOT,
  DEVDIGEST_API_URL: apiUrl,
});

const TOOLS = ['get_blast_radius', 'get_conventions', 'get_findings', 'list_agents', 'run_agent_on_pr'];

describe('stdio process started by .mcp.json', () => {
  for (const mode of ['auto', 'legacy'] as const) {
    it(`lists five tools in ${mode} mode and explains an offline API`, async () => {
      const url = `http://127.0.0.1:${await freePort()}`;
      const transport = new StdioClientTransport({
        command: entry.command,
        args: entry.args,
        env: childEnv(url),
        stderr: 'pipe',
      });
      const client = new Client({ name: 'stdio-test', version: '0.0.0' }, { versionNegotiation: { mode } });
      try {
        await client.connect(transport);
        const { tools } = await client.listTools();
        expect(tools.map((t) => t.name).sort()).toEqual(TOOLS);

        const res = await client.callTool({ name: 'list_agents', arguments: {} });
        expect(res.isError).toBe(true);
        expect(JSON.stringify(res.content)).toContain('./scripts/dev.sh');
      } finally {
        await client.close();
      }
    }, 30_000);
  }

  it('writes only JSON-RPC lines to stdout', async () => {
    const url = `http://127.0.0.1:${await freePort()}`;
    const child = spawn(entry.command, entry.args, { env: childEnv(url), stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', (d: Buffer) => (out += d.toString()));
    const init = {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'raw', version: '0' } },
    };
    child.stdin.write(`${JSON.stringify(init)}\n`);
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`no reply, stdout so far: ${out}`)), 20_000);
      const tick = setInterval(() => {
        if (out.includes('\n')) {
          clearTimeout(timer);
          clearInterval(tick);
          resolve();
        }
      }, 50);
    });
    child.kill();
    const lines = out.split('\n').filter((l) => l.trim() !== '');
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) expect(JSON.parse(line)).toMatchObject({ jsonrpc: '2.0' });
  }, 30_000);

  it('exits 1 with a message on stderr for a bad API URL', async () => {
    const child = spawn(entry.command, entry.args, {
      env: childEnv('https://example.com'),
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let err = '';
    let out = '';
    child.stderr.on('data', (d: Buffer) => (err += d.toString()));
    child.stdout.on('data', (d: Buffer) => (out += d.toString()));
    const code = await new Promise<number | null>((resolve) => child.on('close', resolve));
    expect(code).toBe(1);
    expect(err).toContain('DEVDIGEST_API_URL');
    expect(out).toBe('');
  }, 30_000);
});
