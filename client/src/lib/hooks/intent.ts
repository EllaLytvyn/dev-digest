/* hooks/intent.ts — React Query hooks for a PR's stored intent (the INTENT card). */
"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import type { PrIntentRecord } from "@devdigest/shared";
import { queryKeys } from "./keys";

/** GET /pulls/:id/intent — the stored intent, or `null` when nothing has computed it yet. */
export function useIntent(prId: string | null | undefined) {
  return useQuery({
    queryKey: queryKeys.intent(prId),
    queryFn: () => api.get<PrIntentRecord | null>(`/pulls/${prId}/intent`),
    enabled: !!prId,
  });
}

/** POST /pulls/:id/intent/recompute — one cheap-model call; replaces the cached intent. */
export function useRecomputeIntent(prId: string | null | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<PrIntentRecord>(`/pulls/${prId}/intent/recompute`),
    onSuccess: (record) => qc.setQueryData<PrIntentRecord>(queryKeys.intent(prId), record),
  });
}
