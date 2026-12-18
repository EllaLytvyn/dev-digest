/* hooks/pr-history.ts — prior merged PRs that touched the same files (one GitHub call, server-side). */
"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import type { PrHistory } from "@devdigest/shared";
import { queryKeys } from "./keys";

/** GET /pulls/:id/history. `quiet`: a failure is shown inline by the block, never as a toast. */
export function usePrHistory(prId: string | null | undefined) {
  return useQuery({
    queryKey: queryKeys.prHistory(prId),
    queryFn: () => api.get<PrHistory>(`/pulls/${prId}/history`),
    enabled: !!prId,
    retry: false,
    staleTime: 5 * 60_000,
    meta: { quiet: true },
  });
}
