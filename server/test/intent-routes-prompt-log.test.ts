import { randomUUID } from 'node:crypto';
import { Writable } from 'node:stream';
import Fastify, { type FastifyInstance } from 'fastify';
import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { UnifiedDiff } from '@devdigest/shared';
import { MockLLMProvider } from '../src/adapters/mocks.js';
import { IntentService } from '../src/modules/intent/service.js';
import intentRoutes from '../src/modules/intent/routes.js';

// Route-level contract: the request id (`req.id`) is the correlationId on the prompt_assembly record.
// The real routes + real IntentService run; only the composition root (factory → DB-backed deps) and
// the workspace lookup (DB) are replaced, so the test stays hermetic.
const holder = vi.hoisted(() => ({ service: undefined as unknown }));
vi.mock('../src/modules/intent/factory.js', () => ({ buildIntentService: () => holder.service }));
vi.mock('../src/modules/_shared/context.js', () => ({ getContext: async () => ({ workspaceId: 'ws' }) }));

// The route params schema only accepts UUIDs; any other id is a 400 before the handler runs.
const PR_ID = '11111111-1111-4111-8111-111111111111';

const diff: UnifiedDiff = {
  raw: '+x',
  files: [{ path: 'src/a.ts', additions: 1, deletions: 0, hunks: [] }],
};

function makeService(): IntentService {
  const llm = new MockLLMProvider('openai', {
    structured: { intent: 'Add a.', in_scope: ['a'], out_of_scope: [] },
  });
  return new IntentService({
    repo: {
      getPull: async () => ({ id: PR_ID, repoId: 'repo-1', number: 7, title: 'Add a', body: null }),
      getRepo: async () => ({ owner: 'o', name: 'r', clonePath: null }),
      getIntent: async () => undefined,
      upsertIntent: async () => undefined,
    },
    loadDiff: async () => diff,
    getIssue: async () => null,
    readFileAtRef: async () => {
      throw new Error('unused');
    },
    readFile: async () => null,
    resolveModel: async () => ({ provider: 'openai', model: 'gpt-test' }),
    llm: async () => llm,
    promptLogVerbose: false,
  });
}

let app: FastifyInstance;
let lines: Record<string, unknown>[];
let requestIds: string[];

beforeAll(async () => {
  lines = [];
  requestIds = [];
  const stream = new Writable({
    write(chunk, _enc, cb) {
      for (const l of String(chunk).split('\n')) if (l.trim()) lines.push(JSON.parse(l) as Record<string, unknown>);
      cb();
    },
  });
  holder.service = makeService();
  app = Fastify({ genReqId: () => randomUUID(), logger: { level: 'info', stream } });
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.decorate('container', {} as never);
  app.addHook('onRequest', async (req) => {
    requestIds.push(req.id);
  });
  await app.register(intentRoutes);
  await app.ready();
});

afterAll(async () => {
  await app.close();
});

beforeEach(() => {
  lines.length = 0;
  requestIds.length = 0;
});

const records = () => lines.filter((l) => l.event === 'prompt_assembly');

describe.each([
  ['POST /pulls/:id/intent/recompute', 'POST' as const, `/pulls/${PR_ID}/intent/recompute`],
])('%s', (_name, method, url) => {
  it('logs one prompt_assembly whose correlationId equals this request id', async () => {
    const res = await app.inject({ method, url });
    expect(res.statusCode).toBe(200);

    // contract: exactly one record per classification, tagged with the id of the request that caused it
    const recs = records();
    expect(recs).toHaveLength(1);
    expect(requestIds).toHaveLength(1);
    expect(recs[0]).toMatchObject({ component: 'intent', correlationId: requestIds[0] });
    // the pino child also stamps reqId; it must agree with the correlationId
    expect(recs[0]!.reqId).toBe(requestIds[0]);
  });

  it('a second request gets a different correlationId (no id reuse across requests)', async () => {
    await app.inject({ method, url });
    await app.inject({ method, url });

    // contract: each request is correlated to its own id, never a shared/stale one
    const ids = records().map((r) => r.correlationId);
    expect(ids).toEqual(requestIds);
    expect(new Set(ids).size).toBe(2);
  });
});

describe('GET /pulls/:id/intent', () => {
  it('returns JSON null for a PR without an intent and never calls the model', async () => {
    const res = await app.inject({ method: 'GET', url: `/pulls/${PR_ID}/intent` });
    expect(res.statusCode).toBe(200);
    // The client parses the body as JSON, so an empty body would break it.
    expect(res.body).toBe('null');
    expect(records()).toHaveLength(0);
  });
});
