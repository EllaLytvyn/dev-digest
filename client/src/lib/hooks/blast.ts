/* hooks/blast.ts — React Query hook for a PR's blast radius (repo index, no model call). */
"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import type { BlastRadius } from "@devdigest/shared";
import { queryKeys } from "./keys";

/** GET /pulls/:id/blast — changed symbols and who calls them. */
export function useBlast(prId: string | null | undefined) {
  return useQuery({
    queryKey: queryKeys.blast(prId),
    queryFn: () => api.get<BlastRadius>(`/pulls/${prId}/blast`),
    enabled: !!prId,
  });
}
