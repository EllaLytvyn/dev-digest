/* useLinkedSkillIds — the agent's ordered linked-skill ids with optimistic
   saves (T2/T3/T7). Every change POSTs the whole ordered set; the UI shows the
   new order at once and falls back to the server's list when the save settles
   (on error that IS the rollback; the global MutationCache raises the toast). */
"use client";

import React from "react";
import { useAgentSkillLinks, useSetAgentSkills } from "@/lib/hooks/skills";
import { linkedIdsInOrder, sameOrder } from "./helpers";

export function useLinkedSkillIds(agentId: string) {
  const links = useAgentSkillLinks(agentId);
  const setAgentSkills = useSetAgentSkills();
  const [optimistic, setOptimistic] = React.useState<string[] | null>(null);
  // Only the latest save clears the optimistic list, so a slower earlier
  // response can't flash a stale order while a newer save is in flight.
  const latestSave = React.useRef(0);

  const serverIds = React.useMemo(() => linkedIdsInOrder(links.data ?? []), [links.data]);
  const linkedIds = optimistic ?? serverIds;

  const save = (next: string[]) => {
    if (sameOrder(next, linkedIds)) return;
    const seq = ++latestSave.current;
    setOptimistic(next);
    setAgentSkills.mutate(
      { agentId, skillIds: next },
      {
        onSettled: () => {
          if (latestSave.current === seq) setOptimistic(null);
        },
      },
    );
  };

  return {
    linkedIds,
    save,
    isLoading: links.isLoading,
    isError: links.isError,
    refetch: links.refetch,
  };
}
