import type { BlastDegradedReason } from "@devdigest/shared";

/** Resync job has a hard 120 s limit on the server; wait a little longer than that. */
export const RESYNC_WAIT_MS = 150_000;

/** Reasons whose index is still usable: counters and tree are shown next to the notice. */
export const USABLE_REASON: BlastDegradedReason = "index_partial";

/** Resync cannot help when the feature is switched off. */
export const NO_RESYNC_REASONS: readonly BlastDegradedReason[] = ["flag_off"];

/** i18n key (under `blast.reason`) per reason; `satisfies` fails the build when the contract grows. */
export const REASON_KEYS = {
  flag_off: "flag_off",
  index_failed: "index_failed",
  index_partial: "index_partial",
  repo_too_large: "repo_too_large",
  no_data: "no_data",
} as const satisfies Record<BlastDegradedReason, string>;

/** Graph caps keep the window readable: 10 symbols + 30 callers + 24 endpoints and crons = at most 64 nodes. */
export const GRAPH_LIMITS = { symbols: 10, callersPerSymbol: 10, callers: 30, leaves: 24 } as const;

/** Graph geometry, px. Four columns = 1152 px wide; the window scrolls on smaller screens. */
export const GRAPH_GEOMETRY = { nodeW: 230, nodeH: 44, rowGap: 14, colGap: 72, pad: 8, header: 34, maxLabel: 27 } as const;

/** Graph window width, px: the four columns plus the window padding. */
export const GRAPH_DIALOG_WIDTH = 1220;

/** Room left around the window on a narrow screen: the Modal's 28 px padding on both sides. */
export const GRAPH_DIALOG_MARGIN = 56;
