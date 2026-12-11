import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { loadConfig, type AppConfig } from '../src/platform/config.js';

// Hermetic startup tests for the verbose prompt-logging gate (plan prompt-assembly-logging, T2/T7).
// Fastify's logger writes to stdout / a pino-pretty worker, so the factory is wrapped to spy on
// `app.log.warn` / `app.log.info` the moment the instance is created (buildApp logs before it returns).
// The real Fastify still runs; only the log sink is observed. LOG_LEVEL=silent keeps output quiet and
// avoids the pino-pretty transport that NODE_ENV=development would otherwise start.
vi.mock('fastify', async (importOriginal) => {
  const actual = await importOriginal<typeof import('fastify')>();
  const real = actual.default;
  const wrapped = ((...args: Parameters<typeof real>) => {
    const app = real(...args);
    vi.spyOn(app.log, 'warn');
    vi.spyOn(app.log, 'info');
    return app;
  }) as typeof real;
  return { ...actual, default: wrapped };
});

const env = (extra: Record<string, string>): NodeJS.ProcessEnv => {
  const base = { ...process.env } as NodeJS.ProcessEnv;
  delete base.API_HOST;
  delete base.API_ALLOWED_HOSTS;
  delete base.PROMPT_LOG_VERBOSE;
  return { ...base, LOG_LEVEL: 'silent', ...extra };
};

/** Messages (2nd arg) of a pino-style `log.x(obj, msg)` / `log.x(msg)` spy that mention PROMPT_LOG_VERBOSE / prompt logging. */
function promptLogCalls(spy: unknown): unknown[][] {
  const calls = (spy as { mock: { calls: unknown[][] } }).mock.calls;
  return calls.filter((c) => c.some((a) => typeof a === 'string' && /PROMPT_LOG_VERBOSE|prompt logging/.test(a)));
}

let app: FastifyInstance | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
  vi.restoreAllMocks();
});

describe('startup: PROMPT_LOG_VERBOSE gate', () => {
  it('requested outside local → exactly one warn carrying the reason, no info', async () => {
    // contract: a refused verbose request is announced once (warn, with the refusal reason), never as "verbose on"
    app = await buildApp({ config: loadConfig(env({ NODE_ENV: 'production', PROMPT_LOG_VERBOSE: 'true' })) });
    const warns = promptLogCalls(app.log.warn);
    expect(warns).toHaveLength(1);
    expect(warns[0]![0]).toEqual({ reason: 'NODE_ENV is not development' });
    expect(promptLogCalls(app.log.info)).toHaveLength(0);
  });

  it('allowed verbose (development + loopback) → info, no warn', async () => {
    // contract: when the gate allows verbose, startup says so via info and does not warn
    app = await buildApp({ config: loadConfig(env({ NODE_ENV: 'development', PROMPT_LOG_VERBOSE: 'true' })) });
    expect(promptLogCalls(app.log.info)).toHaveLength(1);
    expect(promptLogCalls(app.log.warn)).toHaveLength(0);
  });

  it('variable unset → neither warn nor info about prompt logging', async () => {
    // contract: nothing requested, nothing announced
    app = await buildApp({ config: loadConfig(env({ NODE_ENV: 'development' })) });
    expect(promptLogCalls(app.log.warn)).toHaveLength(0);
    expect(promptLogCalls(app.log.info)).toHaveLength(0);
  });

  it('buildApp with a config lacking promptLog does not throw and stays silent about it', async () => {
    // contract: tests build partial configs; the startup block must tolerate a missing `promptLog`
    const { promptLog: _omitted, ...partial } = loadConfig(env({ NODE_ENV: 'test' }));
    app = await buildApp({ config: partial as unknown as AppConfig });
    expect(promptLogCalls(app.log.warn)).toHaveLength(0);
    expect(promptLogCalls(app.log.info)).toHaveLength(0);
  });
});
