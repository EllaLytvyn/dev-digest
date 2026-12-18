/* hooks/keys.ts — the single source of React Query keys. Every useQuery and
   every invalidate/remove goes through these factories, so a typo can't make a
   mutation silently miss the cache it means to refresh. Prefix keys (`all`) let
   one call invalidate every variant of a resource. */
/** Ids as the hooks receive them: queries stay disabled until the id exists. */
type Id = string | number | null | undefined;

export const queryKeys = {
  settings: () => ["settings"] as const,
  secretsStatus: () => ["secrets-status"] as const,
  providerModels: {
    all: () => ["provider-models"] as const,
    byProvider: (provider: Id) => ["provider-models", provider] as const,
  },
  repos: () => ["repos"] as const,
  pulls: (repoId: Id) => ["pulls", repoId] as const,
  pull: (prId: Id) => ["pull", prId] as const,
  context: (repoId: Id) => ["context", repoId] as const,
  agents: () => ["agents"] as const,
  agent: (id: Id) => ["agent", id] as const,
  /** Every skill-detail key starts with "skill" so `skillAll()` invalidates them together. */
  skills: () => ["skills"] as const,
  skillAll: () => ["skill"] as const,
  skill: (id: Id) => ["skill", id] as const,
  skillVersions: (id: Id) => ["skill", id, "versions"] as const,
  skillStats: (id: Id) => ["skill", id, "stats"] as const,
  /** Prefix for every agent's linked-skills list. */
  agentSkillsAll: () => ["agent-skills"] as const,
  agentSkills: (agentId: Id) => ["agent-skills", agentId] as const,
  conventions: (repoId: Id) => ["conventions", repoId] as const,
  /** Ids = the accepted candidates the draft is built from. */
  conventionsDraft: (repoId: Id, ids: readonly string[]) => ["conventions-draft", repoId, ids] as const,
  /** Mutation keys, so a page that was left and reopened still sees a running scan. */
  conventionsExtract: (repoId: Id) => ["conventions-extract", repoId] as const,
  conventionsUpdate: (repoId: Id) => ["conventions-update", repoId] as const,
  intent: (prId: Id) => ["intent", prId] as const,
  blast: (prId: Id) => ["blast", prId] as const,
  prHistory: (prId: Id) => ["pr-history", prId] as const,
  smartDiff: (prId: Id) => ["smart-diff", prId] as const,
  prActiveRuns: (prId: Id) => ["pr-active-runs", prId] as const,
  prRuns: (prId: Id) => ["pr-runs", prId] as const,
  reviews: (prId: Id) => ["reviews", prId] as const,
  prComments: (prId: Id) => ["pr-comments", prId] as const,
  repoIntelState: (repoId: Id) => ["repo-intel-state", repoId] as const,
  runTrace: (runId: Id) => ["run-trace", runId] as const,
};
