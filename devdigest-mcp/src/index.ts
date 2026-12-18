import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { ConfigError, parseConfig } from './config.js';
import { createApiClient } from './http/client.js';
import { log } from './log.js';
import { createServer } from './server.js';

try {
  const config = parseConfig(process.env);
  const deps = { api: createApiClient(config), config, log };
  // The API is not checked here: the server starts without it and tools explain how to start it.
  serveStdio(() => createServer(deps), { onerror: (err) => log.error('transport error', err) });
  log.info(`ready, API at ${config.apiUrl}`);
} catch (err) {
  if (err instanceof ConfigError) log.error(err.message);
  else log.error('fatal start error', err);
  process.exit(1);
}
