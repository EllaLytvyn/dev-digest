/** Constants for the DiffViewer. */
import type { SmartDiffRole } from "@devdigest/shared";

/** Display order of role groups (pinned to the enum with `satisfies`, like lib/findings.ts). */
const ROLE_FLAGS = {
  core: true,
  tests: true,
  wiring: true,
  docs: true,
  boilerplate: true,
} satisfies Record<SmartDiffRole, true>;
export const ROLE_ORDER = Object.keys(ROLE_FLAGS) as SmartDiffRole[];

/** Groups that start collapsed. */
export const COLLAPSED_ROLES: readonly SmartDiffRole[] = ["docs", "boilerplate"];

/** i18n keys (prReview namespace) of the role labels. */
export const ROLE_LABEL_KEY = {
  core: "smartDiff.coreLabel",
  tests: "smartDiff.testsLabel",
  wiring: "smartDiff.wiringLabel",
  docs: "smartDiff.docsLabel",
  boilerplate: "smartDiff.boilerplateLabel",
} as const satisfies Record<SmartDiffRole, string>;

/** i18n keys (prReview namespace) of the one-line explanation next to the label. */
export const ROLE_HINT_KEY = {
  core: "smartDiff.coreHint",
  tests: "smartDiff.testsHint",
  wiring: "smartDiff.wiringHint",
  docs: "smartDiff.docsHint",
  boilerplate: "smartDiff.boilerplateHint",
} as const satisfies Record<SmartDiffRole, string>;

/** Colour of the square before the label. Violet and teal have no theme token. */
export const ROLE_COLOR = {
  core: "var(--accent)",
  tests: "#8b5cf6",
  wiring: "var(--warn)",
  docs: "#14b8a6",
  boilerplate: "var(--info)",
} as const satisfies Record<SmartDiffRole, string>;

export type DiffOrder = "smart" | "original";

/** "Open / close all files" of a group. A new `version` applies `open` once; after that each file toggles freely. */
export interface BulkToggle {
  open: boolean;
  version: number;
}

/** Files with this many or fewer changed lines start expanded. */
export const AUTO_EXPAND_MAX_LINES = 200;

/** Matches a unified-diff hunk header, e.g. `@@ -1,2 +1,3 @@`. */
export const HUNK_HEADER_RE = /@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/;
