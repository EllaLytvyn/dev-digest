import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport, McpServer } from '@modelcontextprotocol/server';
import type { ToolDeps } from '../../src/api.js';
import type { Config } from '../../src/config.js';
import { createApiClient } from '../../src/http/client.js';
import { createLogger } from '../../src/log.js';
import { fakeFetch, type FakeFetch, type FakeRoutes } from './fake-api.js';

export const TEST_CONFIG: Config = { apiUrl: 'http://127.0.0.1:3001', runWaitMs: 1000 };

export interface Connected {
  client: Client;
  server: McpServer;
  fake: FakeFetch;
  /** Lines the logger wrote (what would go to stderr). */
  logs: string[];
  close(): Promise<void>;
}

/** An MCP client and server joined in memory, the server backed by a journaled fake API. */
export async function connect(
  register: (server: McpServer, deps: ToolDeps) => void,
  routes: FakeRoutes,
  config: Partial<Config> = {},
): Promise<Connected> {
  const fake = fakeFetch(routes);
  const logs: string[] = [];
  const merged: Config = { ...TEST_CONFIG, ...config };
  const deps: ToolDeps = { api: createApiClient(merged, fake.fetch), config: merged, log: createLogger((l) => logs.push(l)) };

  const server = new McpServer({ name: 'devdigest-test', version: '0.0.0' });
  register(server, deps);
  const client = new Client({ name: 'test-client', version: '0.0.0' });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);

  return {
    client,
    server,
    fake,
    logs,
    close: async () => {
      await client.close();
      await server.close();
    },
  };
}
