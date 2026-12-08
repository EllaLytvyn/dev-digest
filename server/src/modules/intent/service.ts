import type { FeatureModelChoice, Intent, LLMProvider, PrIntentRecord, RepoRef, UnifiedDiff } from '@devdigest/shared';
import { AppError, NotFoundError } from '../../platform/errors.js';
import {
  buildClassifierInput,
  classifyIntent,
  formatComposition,
  formatIntentForPrompt,
  formatSavings,
  isLowConfidence,
  withNotes,
} from './classifier.js';
import { parseReferences, resolveReferences } from './references.js';

/** Sink for the intent log lines. Sizes and names only — never PR content. `RunLogger` fits as-is. */
export interface IntentLog {
  info(msg: string): void;
}

/** The slice of a PR row the service reads. */
export interface IntentPull {
  id: string;
  repoId: string;
  number: number;
  title: string;
  body: string | null;
}

/** The slice of a repo row the service reads. */
export interface IntentRepo {
  owner: string;
  name: string;
  clonePath: string | null;
}

export interface IntentServiceDeps {
  repo: {
    getPull(workspaceId: string, prId: string): Promise<IntentPull | undefined>;
    getRepo(repoId: string): Promise<IntentRepo | undefined>;
    getIntent(prId: string): Promise<Intent | undefined>;
    upsertIntent(prId: string, intent: Intent): Promise<void>;
  };
  loadDiff(workspaceId: string, pull: IntentPull, repo: IntentRepo): Promise<UnifiedDiff>;
  getIssue(repo: RepoRef, n: number): Promise<{ title: string; body?: string | null } | null>;
  readFileAtRef(repo: RepoRef, pull: IntentPull, path: string): Promise<string>;
  readFile(repo: IntentRepo, path: string): Promise<string | null>;
  resolveModel(workspaceId: string): Promise<FeatureModelChoice>;
  llm(provider: FeatureModelChoice['provider']): Promise<Pick<LLMProvider, 'completeStructured'>>;
}

const NOOP_LOG: IntentLog = { info: () => undefined };

/**
 * PR intent: one cheap classifier call over title + body + linked issues/plans
 * + changed paths and `@@` headers (never diff bodies), stored in `pr_intent`.
 */
export class IntentService {
  constructor(private readonly deps: IntentServiceDeps) {}

  /** Stored intent, or compute-and-store when there is none. */
  async getOrCompute(workspaceId: string, prId: string, log: IntentLog = NOOP_LOG): Promise<PrIntentRecord> {
    const { pull, repo } = await this.load(workspaceId, prId);
    const stored = await this.deps.repo.getIntent(pull.id);
    if (stored) return { ...stored, pr_id: pull.id };
    const diff = await this.deps.loadDiff(workspaceId, pull, repo);
    return { ...(await this.compute(workspaceId, pull, repo, diff, log)), pr_id: pull.id };
  }

  /** Always calls the model and overwrites the stored intent. */
  async recompute(workspaceId: string, prId: string, log: IntentLog = NOOP_LOG): Promise<PrIntentRecord> {
    const { pull, repo } = await this.load(workspaceId, prId);
    const diff = await this.deps.loadDiff(workspaceId, pull, repo);
    return { ...(await this.compute(workspaceId, pull, repo, diff, log)), pr_id: pull.id };
  }

  /**
   * For a review run, on the already-loaded diff. Stored intent → no LLM call.
   * Never throws: any failure → `null` (the review proceeds without an intent).
   */
  async computeForRun(
    workspaceId: string,
    pull: IntentPull,
    repo: IntentRepo,
    diff: UnifiedDiff,
    log: IntentLog,
  ): Promise<string | null> {
    try {
      const stored = await this.deps.repo.getIntent(pull.id);
      if (stored) {
        log.info('intent: using stored intent (no LLM call)');
        return formatIntentForPrompt(stored);
      }
      return formatIntentForPrompt(await this.compute(workspaceId, pull, repo, diff, log));
    } catch (err) {
      log.info(`intent: unavailable (${err instanceof AppError ? err.code : err instanceof Error ? err.name : 'UnknownError'})`);
      return null;
    }
  }

  private async load(workspaceId: string, prId: string): Promise<{ pull: IntentPull; repo: IntentRepo }> {
    const pull = await this.deps.repo.getPull(workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');
    const repo = await this.deps.repo.getRepo(pull.repoId);
    if (!repo) throw new NotFoundError('Repo not found');
    return { pull, repo };
  }

  private async compute(
    workspaceId: string,
    pull: IntentPull,
    repo: IntentRepo,
    diff: UnifiedDiff,
    log: IntentLog,
  ): Promise<Intent> {
    const ref: RepoRef = { owner: repo.owner, name: repo.name };
    const refs = parseReferences(pull.body, ref);
    const resolved = await resolveReferences(refs, {
      getIssue: (n) => this.deps.getIssue(ref, n),
      readFileAtPrHead: (path) => this.deps.readFileAtRef(ref, pull, path),
      readFile: (path) => this.deps.readFile(repo, path),
    });

    const input = buildClassifierInput({ pull: { title: pull.title, body: pull.body }, resolved, diff });
    const choice = await this.deps.resolveModel(workspaceId);
    log.info(`intent: classifier call — ${choice.provider}/${choice.model}`);
    log.info(formatComposition(input.composition));
    log.info(formatSavings(input.composition));

    const llm = await this.deps.llm(choice.provider);
    const res = await classifyIntent(llm, choice.model, input);
    log.info(`intent: usage in=${res.tokensIn} out=${res.tokensOut}`);

    const intent = withNotes(res.data, {
      lowConfidence: isLowConfidence({ title: pull.title, body: pull.body }, resolved),
      unavailable: resolved.unavailable,
    });
    await this.deps.repo.upsertIntent(pull.id, intent);
    return intent;
  }
}
