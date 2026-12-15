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

/** Graph caps keep the SVG readable: 10 + 40 + 20 = at most 70 nodes. */
export const GRAPH_LIMITS = { symbols: 10, callersPerSymbol: 4, leaves: 20 } as const;

/** The graph shrinks to this share of its natural size to fit a narrow card; below that it scrolls. */
export const GRAPH_MIN_SCALE = 0.85;

/** Graph geometry, px. Three columns = 456 px, so they fit the card at full page width without scaling. */
export const GRAPH_GEOMETRY = { nodeW: 128, nodeH: 28, rowGap: 10, colGap: 34, pad: 2, maxLabel: 17 } as const;
