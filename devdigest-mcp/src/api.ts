import type {
  Agent,
  BlastRadius,
  ConventionsView,
  PrDetail,
  PrMeta,
  Repo,
  ReviewRecord,
  ReviewRunResponse,
  RunSummary,
} from '@devdigest/shared';
import type { Config } from './config.js';
import type { Logger } from './log.js';

/** An agent as the model may see it: no system_prompt, no stats. */
export type AgentInfo = Pick<Agent, 'id' | 'name' | 'description' | 'model' | 'enabled'>;
export type PullHead = Pick<PrDetail, 'head_sha' | 'files'>;
export type ReviewTrigger = Pick<ReviewRunResponse, 'runs'>;
export type ActiveRun = Pick<RunSummary, 'run_id' | 'agent_id'>;

/**
 * Port to the DevDigest API. Tools and resolvers depend on this interface only;
 * `http/client.ts` implements it. Every method throws `ApiError` on failure.
 */
export interface DevDigestApi {
  listRepos(): Promise<Repo[]>;
  listAgents(): Promise<AgentInfo[]>;
  /** DB-only lookup by number. Any 404 resolves to `null` (also an older API without the route). */
  findPull(repoId: string, number: number): Promise<PrMeta | null>;
  /** Syncs with GitHub on the API side. */
  listPulls(repoId: string): Promise<PrMeta[]>;
  /** Refreshes the stored files as a side effect. */
  getPull(prId: string): Promise<PullHead>;
  /** Starts a paid run. Never retried. */
  triggerReview(prId: string, agentId: string): Promise<ReviewTrigger>;
  listRuns(prId: string): Promise<RunSummary[]>;
  listActiveRuns(prId: string): Promise<ActiveRun[]>;
  listReviews(prId: string): Promise<ReviewRecord[]>;
  getConventions(repoId: string): Promise<ConventionsView>;
  getBlast(prId: string): Promise<BlastRadius>;
}

export interface ToolDeps {
  api: DevDigestApi;
  config: Config;
  log: Logger;
}
