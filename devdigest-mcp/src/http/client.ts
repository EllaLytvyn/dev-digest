import {
  Agent,
  ApiErrorBody,
  BlastRadius,
  ConventionsView,
  PrDetail,
  PrMeta,
  Repo,
  ReviewRecord,
  ReviewRunResponse,
  RunSummary,
} from '@devdigest/shared';
import type { ActiveRun, AgentInfo, DevDigestApi, PullHead, ReviewTrigger } from '../api.js';
import type { Config } from '../config.js';
import { ApiError } from '../errors.js';

// Shared schemas are Zod 3; they only ever parse API responses, here. Never nest them
// in a Zod 4 schema: the structural type below is all this file needs from them.
interface Parser<T> {
  safeParse(input: unknown): { success: true; data: T } | { success: false };
}

const REQUEST_TIMEOUT_MS = 60_000;
const MAX_API_MESSAGE = 300;

const AgentInfoSchema = Agent.pick({
  id: true,
  name: true,
  description: true,
  model: true,
  enabled: true,
});
const PullHeadSchema = PrDetail.pick({ head_sha: true, files: true });
const ReviewTriggerSchema = ReviewRunResponse.pick({ runs: true });
const ActiveRunSchema = RunSummary.pick({ run_id: true, agent_id: true });

const enc = encodeURIComponent;

function causeCodes(err: unknown): string[] {
  const codes: string[] = [];
  let current: unknown = err;
  for (let depth = 0; depth < 4 && current && typeof current === 'object'; depth++) {
    const { code, errors, cause } = current as { code?: unknown; errors?: unknown; cause?: unknown };
    if (typeof code === 'string') codes.push(code);
    if (Array.isArray(errors)) {
      for (const inner of errors) {
        const innerCode = (inner as { code?: unknown } | null)?.code;
        if (typeof innerCode === 'string') codes.push(innerCode);
      }
    }
    current = cause;
  }
  return codes;
}

function networkError(err: unknown, apiUrl: string, route: string): ApiError {
  if (causeCodes(err).includes('ECONNREFUSED')) {
    return new ApiError(
      `DevDigest API is not reachable at ${apiUrl}. Start it with ./scripts/dev.sh from the repository root (add --no-client for the API only), then try again.`,
      { kind: 'offline' },
    );
  }
  const name = err instanceof Error ? err.name : '';
  const detail = name === 'TimeoutError' || name === 'AbortError' ? 'timed out' : 'failed';
  return new ApiError(`The request to DevDigest (${route}) ${detail}. Check that the API is running at ${apiUrl}.`, {
    kind: 'network',
  });
}

function bodyMessage(text: string): { code?: string; message?: string } {
  try {
    const parsed = ApiErrorBody.safeParse(JSON.parse(text));
    if (parsed.success) {
      return { code: parsed.data.error.code, message: parsed.data.error.message.slice(0, MAX_API_MESSAGE) };
    }
  } catch {
    // Not JSON: the body is not trusted or shown.
  }
  return {};
}

function httpError(status: number, text: string, route: string): ApiError {
  const { code, message } = bodyMessage(text);
  const init = code === undefined ? { kind: 'http' as const, status } : { kind: 'http' as const, status, code };
  const detail = message ?? 'no details';
  if (status === 429) {
    return new ApiError('DevDigest rate limit reached. Wait a minute and try again.', init);
  }
  if (status === 404 && code === undefined) {
    return new ApiError(`This DevDigest API has no ${route}. Update and restart it.`, init);
  }
  if (status >= 500) {
    return new ApiError(`DevDigest API failed (${status}): ${detail}. See the API log.`, init);
  }
  if (status === 422) {
    return new ApiError(`DevDigest rejected the request: ${detail}.`, init);
  }
  return new ApiError(`DevDigest answered ${status} for ${route}: ${detail}. Check the arguments, then try again.`, init);
}

function badResponse(route: string, status: number): ApiError {
  return new ApiError(
    `Unexpected response from ${route}. Another service may be using this port, or the API changed.`,
    { kind: 'bad_response', status },
  );
}

/**
 * The only place that talks to the network. Loopback only (enforced by config),
 * no `Origin`, no redirects, no retries: a POST here is a paid model run.
 */
export function createApiClient(
  config: Pick<Config, 'apiUrl'>,
  fetchImpl: typeof fetch = fetch,
  options: { timeoutMs?: number } = {},
): DevDigestApi {
  const timeoutMs = options.timeoutMs ?? REQUEST_TIMEOUT_MS;

  async function request<T>(
    method: 'GET' | 'POST',
    path: string,
    parser: Parser<T>,
    body?: unknown,
  ): Promise<T> {
    const route = `${method} ${path}`;
    const headers: Record<string, string> = { accept: 'application/json' };
    const init: RequestInit = {
      method,
      headers,
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    };
    if (body !== undefined) {
      headers['content-type'] = 'application/json';
      init.body = JSON.stringify(body);
    }

    let response: Response;
    let text: string;
    try {
      response = await fetchImpl(`${config.apiUrl}${path}`, init);
      text = await response.text();
    } catch (err) {
      throw networkError(err, config.apiUrl, route);
    }
    if (!response.ok) throw httpError(response.status, text, route);

    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      throw badResponse(route, response.status);
    }
    const parsed = parser.safeParse(json);
    if (!parsed.success) throw badResponse(route, response.status);
    return parsed.data;
  }

  return {
    listRepos: () => request('GET', '/repos', Repo.array()),
    listAgents: (): Promise<AgentInfo[]> => request('GET', '/agents', AgentInfoSchema.array()),
    async findPull(repoId, number) {
      try {
        return await request('GET', `/repos/${enc(repoId)}/pulls/${enc(String(number))}`, PrMeta);
      } catch (err) {
        if (err instanceof ApiError && err.kind === 'http' && err.status === 404) return null;
        throw err;
      }
    },
    listPulls: (repoId) => request('GET', `/repos/${enc(repoId)}/pulls`, PrMeta.array()),
    getPull: (prId): Promise<PullHead> => request('GET', `/pulls/${enc(prId)}`, PullHeadSchema),
    triggerReview: (prId, agentId): Promise<ReviewTrigger> =>
      request('POST', `/pulls/${enc(prId)}/review`, ReviewTriggerSchema, { agentId }),
    listRuns: (prId) => request('GET', `/pulls/${enc(prId)}/runs`, RunSummary.array()),
    listActiveRuns: (prId): Promise<ActiveRun[]> =>
      request('GET', `/pulls/${enc(prId)}/runs/active`, ActiveRunSchema.array()),
    listReviews: (prId) => request('GET', `/pulls/${enc(prId)}/reviews`, ReviewRecord.array()),
    getConventions: (repoId) => request('GET', `/repos/${enc(repoId)}/conventions`, ConventionsView),
    getBlast: (prId) => request('GET', `/pulls/${enc(prId)}/blast`, BlastRadius),
  };
}
