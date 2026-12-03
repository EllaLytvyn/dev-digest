/* hooks/conventions.ts — React Query hooks for the Conventions page: candidates,
   scan, decisions, and the skill draft built from accepted candidates. */
"use client";

import { keepPreviousData, useIsMutating, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import type {
  ConventionCandidate,
  ConventionPatch,
  ConventionSkillDraft,
  ConventionsExtractResult,
  ConventionsView,
} from "@devdigest/shared";
import { queryKeys } from "./keys";

export function useConventions(repoId: string | null | undefined, enabled = true) {
  return useQuery({
    queryKey: queryKeys.conventions(repoId),
    queryFn: () => api.get<ConventionsView>(`/repos/${repoId}/conventions`),
    enabled: enabled && !!repoId,
  });
}

/** POST /repos/:id/conventions/extract — one model call on the server. */
export function useExtractConventions(repoId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationKey: queryKeys.conventionsExtract(repoId),
    mutationFn: () => api.post<ConventionsExtractResult>(`/repos/${repoId}/conventions/extract`),
    onSuccess: ({ candidates, scan }) =>
      qc.setQueryData<ConventionsView>(queryKeys.conventions(repoId), { candidates, scan }),
  });
}

/** True while a scan of this repo runs, even if the page was left and reopened. */
export function useIsExtracting(repoId: string): boolean {
  return useIsMutating({ mutationKey: queryKeys.conventionsExtract(repoId) }) > 0;
}

/** What a patch looks like on the card before the server answers. */
function applyPatch(c: ConventionCandidate, patch: ConventionPatch): ConventionCandidate {
  return {
    ...c,
    ...(patch.rule !== undefined ? { rule: patch.rule } : {}),
    ...(patch.decision !== undefined
      ? { accepted: patch.decision === "accepted", rejected: patch.decision === "rejected" }
      : {}),
  };
}

/** PATCH /conventions/:id, shown at once. */
export function useUpdateConvention(repoId: string) {
  const qc = useQueryClient();
  const key = queryKeys.conventions(repoId);
  const mutationKey = queryKeys.conventionsUpdate(repoId);
  return useMutation({
    mutationKey,
    // One request at a time, in click order, so the last click wins.
    scope: { id: "update-convention" },
    mutationFn: ({ id, patch }: { id: string; patch: ConventionPatch }) =>
      api.patch<ConventionCandidate>(`/conventions/${id}`, patch),
    onMutate: async ({ id, patch }) => {
      await qc.cancelQueries({ queryKey: key });
      qc.setQueryData<ConventionsView>(key, (old) =>
        old && { ...old, candidates: old.candidates.map((c) => (c.id === id ? applyPatch(c, patch) : c)) },
      );
    },
    // Reload once the last queued click is done; an earlier reload would undo the later ones on screen.
    onSettled: () => {
      if (qc.isMutating({ mutationKey }) === 1) void qc.invalidateQueries({ queryKey: key });
    },
  });
}

/** The skill text merged from these accepted candidates. Saves nothing. */
export function useConventionsDraft(repoId: string, ids: readonly string[]) {
  return useQuery({
    queryKey: queryKeys.conventionsDraft(repoId, ids),
    queryFn: () => api.post<ConventionSkillDraft>(`/repos/${repoId}/conventions/skill-draft`, { ids }),
    enabled: ids.length > 0,
    placeholderData: keepPreviousData,
    // Rules can be edited between two openings of the dialog.
    staleTime: 0,
    gcTime: 0,
  });
}
