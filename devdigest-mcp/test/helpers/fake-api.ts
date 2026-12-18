import {
  Agent,
  ConventionCandidate,
  ConventionsView,
  FindingRecord,
  PrBlast,
  PrDetail,
  PrMeta,
  Repo,
  ReviewRecord,
  RunSummary,
} from '@devdigest/shared';

export interface FakeCall {
  method: string;
  /** Path plus query, e.g. `/pulls/p1/runs`. */
  path: string;
  headers: Record<string, string>;
  body: unknown;
}

export interface FakeResponse {
  status?: number;
  json?: unknown;
  text?: string;
}

export type FakeRoute = FakeResponse | ((call: FakeCall) => FakeResponse | Promise<FakeResponse>);

/** Routes are keyed `"METHOD /path"`. An unknown route throws, so a stray call fails the test. */
export type FakeRoutes = Record<string, FakeRoute>;

export interface FakeFetch {
  fetch: typeof fetch;
  calls: FakeCall[];
  /** Calls whose key (`"METHOD /path"`) equals `key`. */
  callsTo(key: string): FakeCall[];
}

export function fakeFetch(routes: FakeRoutes, baseUrl = 'http://127.0.0.1:3001'): FakeFetch {
  const calls: FakeCall[] = [];

  const impl = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    const method = (init?.method ?? 'GET').toUpperCase();
    const path = `${url.pathname}${url.search}`;
    const headers: Record<string, string> = {};
    new Headers(init?.headers).forEach((value, key) => {
      headers[key.toLowerCase()] = value;
    });
    const call: FakeCall = {
      method,
      path,
      headers,
      body: typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined,
    };
    calls.push(call);

    if (url.origin !== new URL(baseUrl).origin) throw new Error(`fakeFetch: unexpected origin ${url.origin}`);
    const route = routes[`${method} ${path}`];
    if (route === undefined) throw new Error(`fakeFetch: no route for ${method} ${path}`);
    const res = typeof route === 'function' ? await route(call) : route;
    const status = res.status ?? 200;
    const text = res.text ?? (res.json === undefined ? '' : JSON.stringify(res.json));
    return new Response(text, { status, headers: { 'content-type': 'application/json' } });
  };

  return {
    fetch: impl as typeof fetch,
    calls,
    callsTo: (key) => calls.filter((c) => `${c.method} ${c.path}` === key),
  };
}

/** Successive answers for the same route; the last one repeats. */
export function sequence(...responses: FakeResponse[]): FakeRoute {
  let i = 0;
  return () => responses[Math.min(i++, responses.length - 1)] as FakeResponse;
}

// ---- Factories: complete shared objects, parsed so a contract change fails loudly ----

export function repo(over: Record<string, unknown> = {}) {
  return Repo.parse({
    id: 'repo-1',
    workspace_id: 'ws-1',
    owner: 'acme',
    name: 'shop',
    full_name: 'acme/shop',
    default_branch: 'main',
    clone_path: '/tmp/clone',
    last_polled_at: null,
    created_by: null,
    ...over,
  });
}

export function agent(over: Record<string, unknown> = {}) {
  return Agent.parse({
    id: 'agent-1',
    name: 'Security',
    description: 'Looks for security problems.',
    provider: 'openrouter',
    model: 'some/model',
    system_prompt: 'SECRET',
    enabled: true,
    version: 1,
    ...over,
  });
}

export function prMeta(over: Record<string, unknown> = {}) {
  return PrMeta.parse({
    id: 'pr-1',
    number: 7,
    title: 'Add checkout',
    author: 'ann',
    branch: 'feat/checkout',
    base: 'main',
    head_sha: 'sha-1',
    additions: 10,
    deletions: 2,
    files_count: 1,
    status: 'open',
    ...over,
  });
}

export function prDetail(over: Record<string, unknown> = {}) {
  return PrDetail.parse({
    ...prMeta(),
    files: [{ path: 'src/a.ts', additions: 10, deletions: 2, patch: '@@ -1 +1 @@\n-a\n+b' }],
    commits: [],
    ...over,
  });
}

export function runSummary(over: Record<string, unknown> = {}) {
  return RunSummary.parse({
    run_id: 'run-1',
    agent_id: 'agent-1',
    agent_name: 'Security',
    provider: 'openrouter',
    model: 'some/model',
    status: 'done',
    error: null,
    duration_ms: 1000,
    tokens_in: 100,
    tokens_out: 50,
    cost_usd: 0.01,
    findings_count: 0,
    grounding: null,
    ran_at: '2026-12-01T10:00:00Z',
    score: null,
    blockers: null,
    ...over,
  });
}

export function finding(over: Record<string, unknown> = {}) {
  return FindingRecord.parse({
    id: 'f-1',
    severity: 'WARNING',
    category: 'bug',
    title: 'Null dereference',
    file: 'src/a.ts',
    start_line: 3,
    end_line: 4,
    rationale: 'It can be null here.',
    suggestion: null,
    confidence: 0.8,
    review_id: 'rev-1',
    accepted_at: null,
    dismissed_at: null,
    ...over,
  });
}

export function reviewRecord(over: Record<string, unknown> = {}) {
  return ReviewRecord.parse({
    id: 'rev-1',
    pr_id: 'pr-1',
    agent_id: 'agent-1',
    run_id: 'run-1',
    agent_name: 'Security',
    kind: 'review',
    verdict: 'comment',
    summary: 'Looks fine overall.',
    score: 80,
    model: 'some/model',
    created_at: '2026-12-01T10:00:00Z',
    findings: [],
    ...over,
  });
}

export function convention(over: Record<string, unknown> = {}) {
  return ConventionCandidate.parse({
    id: 'c-1',
    rule: 'Use named exports.',
    evidence_path: 'src/a.ts',
    evidence_snippet: 'export const a = 1;',
    confidence: 0.9,
    accepted: true,
    ...over,
  });
}

export function conventionsView(over: Record<string, unknown> = {}) {
  return ConventionsView.parse({
    candidates: [convention()],
    scan: { scanned_at: '2026-12-01T10:00:00Z', sample_files: 12 },
    ...over,
  });
}

export function blastRadius(over: Record<string, unknown> = {}) {
  return PrBlast.parse({
    changed_symbols: [{ name: 'pay', file: 'src/a.ts', kind: 'function' }],
    downstream: [
      {
        symbol: 'pay',
        callers: [{ name: 'checkout', file: 'src/b.ts', line: 12 }],
        callers_total: 1,
        endpoints_affected: ['POST /pay'],
        crons_affected: [],
      },
    ],
    file_facts: [],
    degraded: false,
    reason: null,
    indexed_sha: 'abc123',
    summary: '1 symbol changed.',
    ...over,
  });
}
