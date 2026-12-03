import type { Agent, AgentVersion, CiFailOn, Provider, ReviewStrategy } from '@devdigest/shared';
import { AgentVersionConfig } from '@devdigest/shared';
import type { AgentRow, AgentVersionRow } from './repository.js';

/**
 * Pure helpers for the agents module — DB row ⇄ DTO mapping and the
 * config-version-bump rule. No I/O; behaviour-identical to the previous inline
 * implementations.
 */

/**
 * Map a persisted agent row to the public `Agent` DTO. `skillCount` (linked
 * skills, computed on read) is included only when the caller supplies it.
 */
export function toAgentDto(row: AgentRow, skillCount?: number, runStats?: AgentRunTotals): Agent {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    provider: row.provider as Provider,
    model: row.model,
    system_prompt: row.systemPrompt,
    output_schema: row.outputSchema ?? null,
    enabled: row.enabled,
    version: row.version,
    strategy: row.strategy as ReviewStrategy,
    ci_fail_on: row.ciFailOn as CiFailOn,
    repo_intel: row.repoIntel,
    ...(skillCount !== undefined ? { skill_count: skillCount } : {}),
    ...(runStats ? toRunStatsDto(runStats) : {}),
  };
}

/** Totals over an agent's finished runs. */
export interface AgentRunTotals {
  runs: number;
  avgCostUsd: number | null;
  accepted: number;
  dismissed: number;
}

export const NO_RUNS: AgentRunTotals = { runs: 0, avgCostUsd: null, accepted: 0, dismissed: 0 };

function toRunStatsDto(s: AgentRunTotals): Pick<Agent, 'run_count' | 'accept_rate' | 'avg_cost_usd'> {
  const decided = s.accepted + s.dismissed;
  return {
    run_count: s.runs,
    accept_rate: decided > 0 ? s.accepted / decided : null,
    avg_cost_usd: s.avgCostUsd,
  };
}

/**
 * Problems with a requested set of skill ids: duplicates, and ids that are not
 * skills of the agent's workspace (`known` = the ids that are). Empty = valid.
 */
export function skillIdProblems(requested: string[], known: ReadonlySet<string>): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  const dupes = new Set<string>();
  for (const id of requested) {
    if (seen.has(id)) dupes.add(id);
    seen.add(id);
  }
  if (dupes.size > 0) problems.push(`Duplicate skill id(s): ${[...dupes].join(', ')}`);
  const unknown = [...seen].filter((id) => !known.has(id));
  if (unknown.length > 0) problems.push(`Unknown skill id(s) for this workspace: ${unknown.join(', ')}`);
  return problems;
}

/**
 * Map a persisted `agent_versions` row to the public `AgentVersion` DTO. The
 * stored `config_json` is untyped jsonb (a snapshot from an older config shape
 * could drift), so it is parsed through `AgentVersionConfig` — a malformed
 * snapshot throws here rather than leaking an unvalidated blob to the client.
 */
export function toAgentVersionDto(row: AgentVersionRow): AgentVersion {
  return {
    agent_id: row.agentId,
    version: row.version,
    config: AgentVersionConfig.parse(row.configJson),
    created_at: row.createdAt.toISOString(),
  };
}

/** Fields whose change bumps the agent's config version (anything but `enabled`). */
export interface ConfigChangePatch {
  name?: string;
  description?: string;
  provider?: Provider;
  model?: string;
  systemPrompt?: string;
  outputSchema?: unknown;
  strategy?: ReviewStrategy;
  ciFailOn?: CiFailOn;
  repoIntel?: boolean;
}

/**
 * True when a patch changes config (vs. just toggling `enabled`) relative to the
 * existing row — a config change bumps the version and snapshots agent_versions.
 */
export function isConfigChange(
  existing: Pick<
    AgentRow,
    | 'name'
    | 'description'
    | 'provider'
    | 'model'
    | 'systemPrompt'
    | 'strategy'
    | 'ciFailOn'
    | 'repoIntel'
  >,
  patch: ConfigChangePatch,
): boolean {
  return (
    (patch.name !== undefined && patch.name !== existing.name) ||
    (patch.description !== undefined && patch.description !== existing.description) ||
    (patch.provider !== undefined && patch.provider !== existing.provider) ||
    (patch.model !== undefined && patch.model !== existing.model) ||
    (patch.systemPrompt !== undefined && patch.systemPrompt !== existing.systemPrompt) ||
    (patch.strategy !== undefined && patch.strategy !== existing.strategy) ||
    (patch.ciFailOn !== undefined && patch.ciFailOn !== existing.ciFailOn) ||
    (patch.repoIntel !== undefined && patch.repoIntel !== existing.repoIntel) ||
    patch.outputSchema !== undefined
  );
}
