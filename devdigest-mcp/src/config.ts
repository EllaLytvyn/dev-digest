export interface Config {
  /** Origin of the DevDigest API, always loopback http, no trailing slash. */
  apiUrl: string;
  /** How long run_agent_on_pr waits for a run before returning "running". */
  runWaitMs: number;
}

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigError';
  }
}

export const DEFAULT_API_URL = 'http://127.0.0.1:3001';
export const DEFAULT_RUN_WAIT_SECONDS = 180;
export const MAX_RUN_WAIT_SECONDS = 600;

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);

function parseApiUrl(raw: string): string {
  const hint = `DEVDIGEST_API_URL must look like ${DEFAULT_API_URL} (http, loopback host only, no credentials, path or query).`;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new ConfigError(hint);
  }
  const clean =
    url.protocol === 'http:' &&
    LOOPBACK_HOSTS.has(url.hostname) &&
    url.username === '' &&
    url.password === '' &&
    url.pathname === '/' &&
    url.search === '' &&
    url.hash === '';
  if (!clean) throw new ConfigError(hint);
  return url.origin;
}

function parseWaitSeconds(raw: string): number {
  const hint = `DEVDIGEST_RUN_WAIT_SECONDS must be a whole number from 0 to ${MAX_RUN_WAIT_SECONDS}.`;
  if (!/^\d+$/.test(raw)) throw new ConfigError(hint);
  const seconds = Number(raw);
  if (seconds > MAX_RUN_WAIT_SECONDS) throw new ConfigError(hint);
  return seconds;
}

/** Reads the environment once at start. Empty values count as unset. */
export function parseConfig(env: Record<string, string | undefined> = process.env): Config {
  const url = env.DEVDIGEST_API_URL?.trim();
  const wait = env.DEVDIGEST_RUN_WAIT_SECONDS?.trim();
  return {
    apiUrl: parseApiUrl(url ? url : DEFAULT_API_URL),
    runWaitMs: (wait ? parseWaitSeconds(wait) : DEFAULT_RUN_WAIT_SECONDS) * 1000,
  };
}
