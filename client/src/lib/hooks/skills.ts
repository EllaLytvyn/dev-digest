/* hooks/skills.ts — React Query hooks for M2 Skills: the /skills page (list,
   editor tabs, versions, stats, import) and the agent editor's Skills tab.
   Contract shapes come from @devdigest/shared (types only — see client INSIGHTS
   "Runtime imports from @devdigest/shared break the Next build"). */
"use client";

import { useQuery, useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { api } from "../api";
import type {
  AgentSkillLink,
  Skill,
  SkillCreate,
  SkillImportPreview,
  SkillImportRequest,
  SkillStats,
  SkillUpdate,
  SkillVersion,
} from "@devdigest/shared";
import { queryKeys } from "./keys";

/** Everything a skill change can make stale: the list, every detail/versions/stats
 *  key, and every agent's linked-skills list (counts, enabled state). */
function invalidateSkills(qc: QueryClient) {
  void qc.invalidateQueries({ queryKey: queryKeys.skills() });
  void qc.invalidateQueries({ queryKey: queryKeys.skillAll() });
  void qc.invalidateQueries({ queryKey: queryKeys.agentSkillsAll() });
}

// ---- reads -------------------------------------------------------------------

/** All workspace skills with agent_count / pull_rate / accept_rate. */
export function useSkills() {
  return useQuery({
    queryKey: queryKeys.skills(),
    queryFn: () => api.get<Skill[]>("/skills"),
  });
}

/** One skill, incl. body_tokens of the saved body. */
export function useSkill(id: string | null | undefined) {
  return useQuery({
    queryKey: queryKeys.skill(id),
    queryFn: () => api.get<Skill>(`/skills/${id}`),
    enabled: !!id,
  });
}

/** Body snapshots, newest first. */
export function useSkillVersions(id: string | null | undefined) {
  return useQuery({
    queryKey: queryKeys.skillVersions(id),
    queryFn: () => api.get<SkillVersion[]>(`/skills/${id}/versions`),
    enabled: !!id,
  });
}

/** 30-day stats (correlation: runs whose prompt contained the skill). */
export function useSkillStats(id: string | null | undefined) {
  return useQuery({
    queryKey: queryKeys.skillStats(id),
    queryFn: () => api.get<SkillStats>(`/skills/${id}/stats`),
    enabled: !!id,
  });
}

/** An agent's linked skills, ordered (agent_skills.order ascending). */
export function useAgentSkillLinks(agentId: string | null | undefined) {
  return useQuery({
    queryKey: queryKeys.agentSkills(agentId),
    queryFn: () => api.get<AgentSkillLink[]>(`/agents/${agentId}/skills`),
    enabled: !!agentId,
  });
}

// ---- writes ------------------------------------------------------------------

/** POST /skills — manual create, or a confirmed import (source 'imported_file' → saved disabled). */
export function useCreateSkill() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: SkillCreate) => api.post<Skill>("/skills", input),
    onSuccess: () => invalidateSkills(qc),
  });
}

export interface UpdateSkillInput {
  id: string;
  patch: SkillUpdate;
}

/** PUT /skills/:id — content change bumps the version; `enabled` alone does not. */
export function useUpdateSkill() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, patch }: UpdateSkillInput) => api.put<Skill>(`/skills/${id}`, patch),
    onSuccess: () => invalidateSkills(qc),
  });
}

export function useDeleteSkill() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.del<{ ok: boolean }>(`/skills/${id}`),
    onSuccess: (_d, id) => {
      qc.removeQueries({ queryKey: queryKeys.skill(id) });
      invalidateSkills(qc);
      void qc.invalidateQueries({ queryKey: queryKeys.agents() });
    },
  });
}

/** POST /skills/:id/restore — creates a NEW version with that version's body. */
export function useRestoreSkillVersion() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, version }: { id: string; version: number }) =>
      api.post<Skill>(`/skills/${id}/restore`, { version }),
    onSuccess: () => invalidateSkills(qc),
  });
}

/** POST /skills/import/preview — parses the upload; saves NOTHING. */
export function usePreviewSkillImport() {
  return useMutation({
    mutationFn: (req: SkillImportRequest) =>
      api.post<SkillImportPreview>("/skills/import/preview", req),
  });
}

/** POST /agents/:id/skills — replace the agent's whole ordered skill set. */
export function useSetAgentSkills() {
  const qc = useQueryClient();
  return useMutation({
    // Same scope = one request at a time, in click order, so the last click wins.
    scope: { id: "set-agent-skills" },
    mutationFn: ({ agentId, skillIds }: { agentId: string; skillIds: string[] }) =>
      api.post<AgentSkillLink[]>(`/agents/${agentId}/skills`, { skill_ids: skillIds }),
    onSuccess: (links, { agentId }) => {
      qc.setQueryData(queryKeys.agentSkills(agentId), links);
      void qc.invalidateQueries({ queryKey: queryKeys.agents() });
      void qc.invalidateQueries({ queryKey: queryKeys.skills() });
      void qc.invalidateQueries({ queryKey: queryKeys.skillAll() });
    },
  });
}
