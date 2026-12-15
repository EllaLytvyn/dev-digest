import type { Container } from '../../platform/container.js';
import { readContainedFile } from '../../platform/contained-read.js';
import { loadDiff } from '../reviews/diff-loader.js';
import { resolveFeatureModel } from '../settings/feature-models.js';
import { INTENT_FEATURE } from './constants.js';
import { IntentService } from './service.js';

/**
 * Composition for the intent service — the one place that knows the Container.
 * Used by the routes and by the review run executor.
 */
export function buildIntentService(container: Container): IntentService {
  const reviewRepo = container.reviewRepo;
  return new IntentService({
    repo: reviewRepo,
    loadDiff: (workspaceId, pull, repo) =>
      // `pull` / `repo` here are the full rows the repository returned.
      loadDiff(container, reviewRepo, workspaceId, pull as Parameters<typeof loadDiff>[3], repo as Parameters<typeof loadDiff>[4]),
    getIssue: async (repo, n) => {
      try {
        return await (await container.github()).getIssue(repo, n);
      } catch {
        return null; // no token / not found: best-effort
      }
    },
    readFileAtRef: async (repo, pull, path) => {
      await container.git.fetchPullHead(repo, pull.number).catch(() => undefined);
      return container.git.readFileAtRef(repo, `pr-${pull.number}`, path);
    },
    readFile: async (repo, path) =>
      repo.clonePath ? readContainedFile(repo.clonePath, path) : null,
    resolveModel: (workspaceId) => resolveFeatureModel(container, workspaceId, INTENT_FEATURE),
    llm: (provider) => container.llm(provider),
    // Optional chaining: some tests build a partial config. Fail-closed → basic detail.
    promptLogVerbose: container.config.promptLog?.verbose === true,
  });
}
