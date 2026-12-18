import type { PrMeta, Repo } from '@devdigest/shared';
import type { AgentInfo, DevDigestApi } from '../api.js';
import { ToolError } from '../errors.js';
import { listNames } from '../format.js';

const MAX_OPEN_PRS_SHOWN = 5;

/** `owner/name` (case-insensitive), or a short name when exactly one repository has it. */
export async function resolveRepo(api: Pick<DevDigestApi, 'listRepos'>, input: string): Promise<Repo> {
  const wanted = input.trim().toLowerCase();
  const repos = await api.listRepos();

  const byFullName = repos.find((r) => r.full_name.toLowerCase() === wanted);
  if (byFullName) return byFullName;

  const byName = repos.filter((r) => r.name.toLowerCase() === wanted);
  if (byName.length === 1) return byName[0] as Repo;
  if (byName.length > 1) {
    throw new ToolError(
      `Several repositories are named "${input.trim()}": ${listNames(byName.map((r) => r.full_name))}. Pass owner/name.`,
    );
  }
  throw new ToolError(
    `Repository "${input.trim()}" is not in DevDigest. Available: ${listNames(repos.map((r) => r.full_name))}. Add it in the web app.`,
  );
}

/**
 * The repository a reviewed PR belongs to, when the caller gave only a number. DB lookups only.
 * A number may exist in several repositories; the one with review runs wins.
 */
export async function resolveReviewedRepo(
  api: Pick<DevDigestApi, 'listRepos' | 'findPull' | 'listRuns'>,
  number: number,
): Promise<Repo> {
  const repos = await api.listRepos();
  const pulls = await Promise.all(repos.map((r) => api.findPull(r.id, number)));
  const stored = repos.flatMap((repo, i) => {
    const prId = pulls[i]?.id;
    return prId ? [{ repo, prId }] : [];
  });
  if (stored.length === 0) {
    throw new ToolError(
      `PR ${number} is not stored in DevDigest. Pass repo as owner/name to look it up on GitHub. Available: ${listNames(repos.map((r) => r.full_name))}.`,
    );
  }
  if (stored.length === 1) return (stored[0] as { repo: Repo }).repo;

  const runs = await Promise.all(stored.map((s) => api.listRuns(s.prId)));
  const reviewed = stored.filter((_, i) => (runs[i]?.length ?? 0) > 0);
  if (reviewed.length === 1) return (reviewed[0] as { repo: Repo }).repo;
  const names = (reviewed.length > 0 ? reviewed : stored).map((s) => s.repo.full_name);
  throw new ToolError(`PR ${number} exists in several repositories: ${listNames(names)}. Pass repo.`);
}

/**
 * PR by number: the DB-only lookup first; when it finds nothing (or the API predates the
 * route) one GitHub-backed list is searched, which also syncs the PR into the DB.
 */
export async function resolvePull(
  api: Pick<DevDigestApi, 'findPull' | 'listPulls'>,
  repo: Pick<Repo, 'id' | 'full_name'>,
  number: number,
): Promise<PrMeta> {
  const known = await api.findPull(repo.id, number);
  if (known) return known;

  const pulls = await api.listPulls(repo.id);
  const found = pulls.find((p) => p.number === number);
  if (found) return found;

  const open = pulls
    .filter((p) => p.status === 'open')
    .slice(0, MAX_OPEN_PRS_SHOWN)
    .map((p) => String(p.number));
  throw new ToolError(
    `PR ${number} is not in DevDigest for ${repo.full_name}. Open PRs: ${listNames(open)}. GitHub sync covers the 50 most recently updated PRs.`,
  );
}

/** Exact id first, then the name (trimmed, case-insensitive). */
export async function resolveAgent(api: Pick<DevDigestApi, 'listAgents'>, input: string): Promise<AgentInfo> {
  const wanted = input.trim();
  const agents = await api.listAgents();

  const byId = agents.find((a) => a.id === wanted);
  if (byId) return byId;

  const byName = agents.filter((a) => a.name.trim().toLowerCase() === wanted.toLowerCase());
  if (byName.length === 1) return byName[0] as AgentInfo;
  if (byName.length > 1) {
    throw new ToolError(`Several agents are named "${wanted}": ${listNames(byName.map((a) => a.id))}. Pass the id.`);
  }
  throw new ToolError(
    `Agent "${wanted}" not found. Available: ${listNames(agents.map((a) => a.name))}. Call list_agents for ids.`,
  );
}
