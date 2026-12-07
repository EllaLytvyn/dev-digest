/* SkillsTab helpers — pure ordering/linking rules for the agent editor's Skills
   tab (client spec M2 §10, T1–T4). The agent's link set is an ordered list of
   skill ids; every change sends that whole list to POST /agents/:id/skills. */
import type { AgentSkillLink, Skill } from "@devdigest/shared";

export interface SkillRow {
  skill: Skill;
  /** Linked to this agent (has a position in the prompt). */
  linked: boolean;
}

/** The agent's linked skill ids in prompt order (`order` ascending). */
export function linkedIdsInOrder(links: readonly AgentSkillLink[]): string[] {
  return [...links].sort((a, b) => a.order - b.order).map((l) => l.skill_id);
}

/**
 * T1: every workspace skill, linked first in link order, then unlinked by name.
 * Linked ids with no workspace skill (deleted meanwhile) are dropped.
 */
export function orderForAgentTab(skills: readonly Skill[], linkedIds: readonly string[]): SkillRow[] {
  const byId = new Map(skills.map((sk) => [sk.id, sk]));
  const linkedSet = new Set(linkedIds);
  const linked = linkedIds.flatMap((id) => {
    const skill = byId.get(id);
    return skill ? [{ skill, linked: true }] : [];
  });
  const unlinked = skills
    .filter((sk) => !linkedSet.has(sk.id))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((skill) => ({ skill, linked: false }));
  return [...linked, ...unlinked];
}

/** T2: check → append to the end of the linked list; uncheck → remove. */
export function toggleLinked(linkedIds: readonly string[], id: string, linked: boolean): string[] {
  const rest = linkedIds.filter((x) => x !== id);
  return linked ? [...rest, id] : rest;
}

/** T3: move a linked id to `toIndex` (clamped). Unknown id → unchanged copy. */
export function moveLinked(linkedIds: readonly string[], id: string, toIndex: number): string[] {
  const from = linkedIds.indexOf(id);
  if (from === -1) return [...linkedIds];
  const next = linkedIds.filter((x) => x !== id);
  const to = Math.max(0, Math.min(toIndex, next.length));
  next.splice(to, 0, id);
  return next;
}

/** T4: N = linked skills that are globally enabled (the ones injected into the prompt). */
export function countEnabledLinked(rows: readonly SkillRow[]): number {
  return rows.filter((r) => r.linked && r.skill.enabled).length;
}

/** Case-insensitive name filter; blank query matches everything. */
export function matchesFilter(skill: Pick<Skill, "name">, query: string): boolean {
  const q = query.trim().toLowerCase();
  return q === "" || skill.name.toLowerCase().includes(q);
}

/** Whether two ordered id lists are identical (skip no-op saves). */
export function sameOrder(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}
