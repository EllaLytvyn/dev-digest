"use client";

import React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useRepoIntelStatus, useResyncRepoIntel } from "@/lib/hooks/repo-intel";
import { queryKeys } from "@/lib/hooks/keys";
import { RESYNC_WAIT_MS } from "./constants";

export type ResyncPhase = "idle" | "running" | "done" | "timeout" | "notStarted";

interface Baseline {
  updatedAt: string;
  sha: string;
}

/**
 * Resync with a bounded wait: remember the index stamp before the POST, poll the state
 * until `updatedAt` or `lastIndexedSha` moves, then refetch the blast radius.
 */
export function useResyncIndex(repoId: string | null, prId: string | null) {
  const qc = useQueryClient();
  const [phase, setPhase] = React.useState<ResyncPhase>("idle");
  const baseline = React.useRef<Baseline | null>(null);
  const busy = React.useRef(false);
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const mounted = React.useRef(true);
  React.useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const status = useRepoIntelStatus(repoId, phase === "running");
  const resync = useResyncRepoIntel(repoId);

  const clearTimer = React.useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  }, []);
  React.useEffect(() => clearTimer, [clearTimer]);

  const data = status.data;
  React.useEffect(() => {
    const base = baseline.current;
    if (phase !== "running" || !base || !data) return;
    if (data.updatedAt !== base.updatedAt || data.lastIndexedSha !== base.sha) {
      clearTimer();
      baseline.current = null;
      // "done" only once the refetched blast has landed, otherwise the notice flashes the stale reason.
      const refetched = prId ? qc.invalidateQueries({ queryKey: queryKeys.blast(prId) }) : Promise.resolve();
      void refetched
        .catch(() => undefined)
        .then(() => {
          if (mounted.current) setPhase("done");
        });
    }
  }, [phase, data, prId, qc, clearTimer]);

  const start = React.useCallback(async () => {
    // The ref also stops a second click that lands before the button is rendered disabled.
    if (!repoId || busy.current) return;
    busy.current = true;
    baseline.current = null;
    setPhase("running");
    let next: ResyncPhase = "running";
    try {
      const before = (await status.refetch()).data;
      // Without a known starting point any later answer would look like a finished resync.
      if (!before) next = "notStarted";
      else {
        baseline.current = { updatedAt: before.updatedAt, sha: before.lastIndexedSha };
        if ((await resync.mutateAsync()).degraded) next = "notStarted";
      }
    } catch {
      // The failed POST is already toasted globally.
      next = "idle";
    }
    busy.current = false;
    if (!mounted.current) return;
    if (next !== "running") {
      baseline.current = null;
      setPhase(next);
      return;
    }
    clearTimer();
    timer.current = setTimeout(() => setPhase((p) => (p === "running" ? "timeout" : p)), RESYNC_WAIT_MS);
  }, [repoId, status, resync, clearTimer]);

  return { phase, start };
}
