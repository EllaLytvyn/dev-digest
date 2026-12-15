import type { McpServer, ServerContext } from '@modelcontextprotocol/server';
import { z } from 'zod';
import type { ToolDeps } from '../api.js';
import { ApiError, ToolError } from '../errors.js';
import { resolveAgent, resolvePull, resolveRepo } from '../http/resolve.js';
import { loadRunResult, RunAgentResultSchema, type RunAgentResult, type RunRef } from '../run-result.js';
import type { Logger } from '../log.js';
import { handle, PAID_RUN, prArg, repoArg } from './common.js';

export const POLL_INTERVAL_MS = 3000;
const MAX_READ_FAILURES = 3;

const DESCRIPTION =
  'Start a new paid DevDigest review of a pull request with one agent, wait for it and return its verdict and findings. Call it only when the user asks for a new review. If it is still running when the wait ends, returns status "running" and a run_id to read with get_findings.';

const InputSchema = z.object({
  repo: repoArg,
  pr: prArg,
  agent: z.string().describe('Agent name or id from list_agents.'),
});

type RunArgs = z.infer<typeof InputSchema>;

/** Tells the client the call is alive: clients that drop a call after 60 s start their clock again. */
type Beat = (waitedMs: number) => Promise<void>;

function progressBeat(ctx: ServerContext, totalMs: number, log: Logger): Beat {
  const progressToken = ctx.mcpReq._meta?.progressToken;
  // No token: the client did not ask for progress, and the spec forbids sending it.
  if (progressToken === undefined) return async () => {};
  return async (waitedMs) => {
    const progress = Math.round(waitedMs / 1000);
    try {
      await ctx.mcpReq.notify({
        method: 'notifications/progress',
        params: { progressToken, progress, total: Math.round(totalMs / 1000), message: `Review is running, ${progress} s` },
      });
    } catch (err) {
      // Progress is a courtesy: the paid run must still be awaited and returned.
      log.error('progress notification failed', err);
    }
  };
}

const q = (s: string): string => JSON.stringify(s);
const sentence = (s: string): string => (/[.!?]$/.test(s.trim()) ? s.trim() : `${s.trim()}.`);

/** Resolves after `ms`, or early when the client aborts. Global `setTimeout`, so fake timers drive it. */
function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const done = (): void => {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener('abort', done, { once: true });
  });
}

/** A POST that certainly never reached the server: no connection, or a 4xx answer (incl. 429). */
function notStarted(err: ApiError): boolean {
  return err.kind === 'offline' || (err.kind === 'http' && err.status !== undefined && err.status < 500);
}

function runningResult(ref: RunRef, runId: string, agent: string, joined: boolean): RunAgentResult {
  return {
    status: 'running',
    repo: ref.repo,
    pr: ref.pr,
    run_id: runId,
    agent,
    counts: { critical: 0, warning: 0, suggestion: 0 },
    total: 0,
    returned: 0,
    offset: 0,
    hidden_dismissed: 0,
    findings: [],
    hint: `Run ${runId} is still running. When it is done, call get_findings with repo ${q(ref.repo)}, pr ${ref.pr}, run_id ${q(runId)}.`,
    joined_existing_run: joined,
  };
}

async function runAgentOnPr(deps: ToolDeps, args: RunArgs, signal: AbortSignal, beat: Beat): Promise<RunAgentResult> {
  const { api, config } = deps;

  const repo = await resolveRepo(api, args.repo);
  const agent = await resolveAgent(api, args.agent);
  const pull = await resolvePull(api, repo, args.pr);
  const prId = pull.id;
  if (!prId) {
    throw new ToolError(
      `PR ${pull.number} of ${repo.full_name} has no stored id yet. Nothing was started. Try again in a moment.`,
    );
  }
  const ref: RunRef = { repo: repo.full_name, pr: pull.number, prId };

  // Join an active run of the same agent instead of paying for a second one.
  const active = await api.listActiveRuns(prId);
  const existing = active.find((r) => r.agent_id === agent.id);
  let runId: string;
  const joined = existing !== undefined;

  if (existing) {
    runId = existing.run_id;
  } else {
    // getPull refreshes the stored files; a new head_sha means the list sync is due, or the
    // review would read the old commit.
    const detail = await api.getPull(prId);
    if (detail.head_sha !== pull.head_sha) await api.listPulls(repo.id);

    const noDiff =
      detail.files.length === 0 || (detail.files.every((f) => !f.patch) && repo.clone_path === null);
    if (noDiff) {
      throw new ToolError(
        `No diff is available for ${ref.repo} PR ${ref.pr}. Nothing was started. Check the GitHub token in Settings.`,
      );
    }

    // The only POST of this call. Never retried.
    try {
      const started = await api.triggerReview(prId, agent.id);
      const first = started.runs[0];
      if (!first) throw new ApiError('DevDigest returned no run.', { kind: 'bad_response' });
      runId = first.run_id;
    } catch (err) {
      if (!(err instanceof ApiError)) throw err;
      if (notStarted(err)) throw new ToolError(`${sentence(err.message)} Nothing was started.`);
      throw new ToolError(
        `${sentence(err.message)} The run may have started. Check get_findings before you run it again.`,
      );
    }
  }

  // Wait. Only reads happen here; an abort or a deadline just stops the waiting.
  let waited = 0;
  let failures = 0;
  for (;;) {
    if (signal.aborted) break;
    try {
      const runs = await api.listRuns(prId);
      failures = 0;
      const run = runs.find((r) => r.run_id === runId);
      if (!run) {
        throw new ToolError(
          `The run ${runId} was deleted before it finished. Call run_agent_on_pr to start a new one.`,
        );
      }
      if (run.status === 'done' || run.status === 'failed' || run.status === 'cancelled') {
        const result = await loadRunResult(api, ref, run);
        return { ...result, joined_existing_run: joined };
      }
    } catch (err) {
      if (!(err instanceof ApiError)) throw err;
      failures += 1;
      if (failures >= MAX_READ_FAILURES) {
        throw new ToolError(
          `Lost contact with DevDigest while waiting for run ${runId}: ${sentence(err.message)} The run may still be going. Do not start it again; call get_findings with repo ${q(ref.repo)}, pr ${ref.pr}, run_id ${q(runId)}.`,
        );
      }
    }
    if (waited >= config.runWaitMs) break;
    const step = Math.min(POLL_INTERVAL_MS, config.runWaitMs - waited);
    await sleep(step, signal);
    waited += step;
    if (!signal.aborted) await beat(waited);
  }

  return runningResult(ref, runId, agent.name, joined);
}

export function registerRunAgentOnPr(server: McpServer, deps: ToolDeps): void {
  server.registerTool(
    'run_agent_on_pr',
    {
      description: DESCRIPTION,
      inputSchema: InputSchema,
      outputSchema: RunAgentResultSchema,
      annotations: PAID_RUN,
    },
    (args, ctx) => handle(deps.log, () => runAgentOnPr(deps, args, ctx.mcpReq.signal, progressBeat(ctx, deps.config.runWaitMs, deps.log))),
  );
}
