/* hooks/smart-diff.ts — React Query hook for a PR's role-grouped file list. */
"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import type { SmartDiffResponse } from "@devdigest/shared";
import { queryKeys } from "./keys";

/** GET /pulls/:id/smart-diff — DB-only read (roles by path + finding lines of the latest reviews). */
export function usePrSmartDiff(prId: string | null | undefined) {
  return useQuery({
    queryKey: queryKeys.smartDiff(prId),
    queryFn: () => api.get<SmartDiffResponse>(`/pulls/${prId}/smart-diff`),
    enabled: !!prId,
  });
}
