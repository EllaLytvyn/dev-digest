/* lib/skills.ts — pure skill helpers shared by the /skills page and the agent
   editor's Skills tab. Types only from @devdigest/shared (a value import breaks
   the Next build — client INSIGHTS). */
import type { SkillSource, SkillType } from "@devdigest/shared";

/** Type badge / icon colour (design: rubric blue, convention green, security red, custom grey). */
export const SKILL_TYPE_COLOR = {
  rubric: "var(--accent)",
  convention: "var(--ok)",
  security: "var(--crit)",
  custom: "var(--text-muted)",
} as const satisfies Record<SkillType, string>;

/** Runtime list of skill types (type <select> options), pinned to the contract by the map above. */
export const SKILL_TYPES = Object.keys(SKILL_TYPE_COLOR) as SkillType[];

/** Source label shown on the skill card. */
export const SOURCE_LABEL = {
  manual: "Manual",
  extracted: "Extracted",
  community: "Community",
  imported_url: "Imported",
  imported_file: "Imported",
} as const satisfies Record<SkillSource, string>;

/** Whether a skill came from outside (import) — such skills start disabled and need vetting. */
export function isImported(source: SkillSource): boolean {
  return source === "imported_file" || source === "imported_url";
}

/** Rough token estimate for an UNSAVED body (saved bodies use the server's exact `body_tokens`). */
export function approxTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

/**
 * The exact block a skill contributes to the prompt's "## Skills / rules"
 * section. MUST mirror server `renderSkill` (server/src/modules/reviews/helpers.ts):
 * `### name`, the description (omitted when blank), a blank line, the body.
 */
export function renderSkillBlock(skill: { name: string; description: string; body: string }): string {
  const description = skill.description.trim();
  return [`### ${skill.name.trim()}`, ...(description ? [description] : []), "", skill.body.trim()].join("\n");
}

// ---- rates (pull frequency / accept rate) ------------------------------------

/** Accept-rate colour thresholds, in whole percent (design: `78% accept` on cards). */
export const ACCEPT_OK_PCT = 70;
export const ACCEPT_WARN_PCT = 50;

/** 0..1 rate → whole percent; null/undefined (no data, D10) stays null. */
export function toPercent(rate: number | null | undefined): number | null {
  return rate == null ? null : Math.round(rate * 100);
}

/** `74%`, or `—` when there is no data (null ≠ 0%: no runs / no decided findings). */
export function formatRate(rate: number | null | undefined): string {
  const pct = toPercent(rate);
  return pct == null ? "—" : `${pct}%`;
}

/** Accept-rate colour: ≥70% ok, 50–69% warn, <50% crit; no data → undefined (uncoloured). */
export function acceptColor(rate: number | null | undefined): string | undefined {
  const pct = toPercent(rate);
  if (pct == null) return undefined;
  if (pct >= ACCEPT_OK_PCT) return "var(--ok)";
  if (pct >= ACCEPT_WARN_PCT) return "var(--warn)";
  return "var(--crit)";
}

// ---- line diff (Versions tab) ------------------------------------------------

export type DiffLine = { kind: "same" | "add" | "del"; text: string };
export type DiffRow = DiffLine | { kind: "gap"; count: number };

/** Above this many LCS cells the diff degrades to "all removed, then all added"
 *  instead of allocating a huge table (bodies are ≤ 50k chars, so this is rare). */
const MAX_LCS_CELLS = 4_000_000;

function splitLines(text: string): string[] {
  return text === "" ? [] : text.split("\n");
}

/**
 * Line diff a → b via LCS (no dependency). Common prefix/suffix are trimmed
 * before the O(n·m) table. On a tie a removal comes before an addition, so a
 * changed line reads `- old` then `+ new`.
 */
export function lineDiff(a: string, b: string): DiffLine[] {
  const A = splitLines(a);
  const B = splitLines(b);
  let start = 0;
  while (start < A.length && start < B.length && A[start] === B[start]) start++;
  let endA = A.length;
  let endB = B.length;
  while (endA > start && endB > start && A[endA - 1] === B[endB - 1]) {
    endA--;
    endB--;
  }
  const midA = A.slice(start, endA);
  const midB = B.slice(start, endB);
  const same = (text: string): DiffLine => ({ kind: "same", text });
  const head = A.slice(0, start).map(same);
  const tail = A.slice(endA).map(same);

  const n = midA.length;
  const m = midB.length;
  const mid: DiffLine[] = [];
  if (n * m > MAX_LCS_CELLS) {
    midA.forEach((text) => mid.push({ kind: "del", text }));
    midB.forEach((text) => mid.push({ kind: "add", text }));
    return [...head, ...mid, ...tail];
  }

  // lcs[i*w + j] = LCS length of midA[i..] and midB[j..]
  const w = m + 1;
  const lcs = new Uint32Array((n + 1) * w);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i * w + j] =
        midA[i] === midB[j] ? lcs[(i + 1) * w + j + 1]! + 1 : Math.max(lcs[(i + 1) * w + j]!, lcs[i * w + j + 1]!);
    }
  }
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (midA[i] === midB[j]) {
      mid.push(same(midA[i]!));
      i++;
      j++;
    } else if (lcs[(i + 1) * w + j]! >= lcs[i * w + j + 1]!) {
      mid.push({ kind: "del", text: midA[i++]! });
    } else {
      mid.push({ kind: "add", text: midB[j++]! });
    }
  }
  while (i < n) mid.push({ kind: "del", text: midA[i++]! });
  while (j < m) mid.push({ kind: "add", text: midB[j++]! });
  return [...head, ...mid, ...tail];
}

/** Whether a diff has any added or removed line. */
export function hasChanges(lines: DiffLine[]): boolean {
  return lines.some((l) => l.kind !== "same");
}

/**
 * Collapse unchanged runs that are further than `context` lines from any
 * change into a single `gap` row (how many lines were hidden).
 */
export function collapseDiff(lines: DiffLine[], context = 3): DiffRow[] {
  const keep = new Array<boolean>(lines.length).fill(false);
  lines.forEach((l, idx) => {
    if (l.kind === "same") return;
    for (let k = Math.max(0, idx - context); k <= Math.min(lines.length - 1, idx + context); k++) keep[k] = true;
  });
  const rows: DiffRow[] = [];
  let hidden = 0;
  lines.forEach((l, idx) => {
    if (keep[idx]) {
      if (hidden > 0) rows.push({ kind: "gap", count: hidden });
      hidden = 0;
      rows.push(l);
    } else {
      hidden++;
    }
  });
  if (hidden > 0) rows.push({ kind: "gap", count: hidden });
  return rows;
}
