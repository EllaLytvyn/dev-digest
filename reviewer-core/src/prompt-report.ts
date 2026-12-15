/**
 * Prompt-assembly report: METADATA about how a prompt was built, never its content.
 *
 * Why each field exists:
 *  - `name` / `source`  — which section it is and who produced it, so a log reader can
 *    tell "the diff blew the budget" from "specs did".
 *  - `trust`            — whether the section is trusted instructions or untrusted data
 *    (wrapped in <untrusted>), useful when diagnosing injection concerns.
 *  - `chars` / `approxTokens` — the size of the rendered block (token budget planning).
 *  - `truncated`        — the section was cut before rendering (e.g. PR description cap).
 *  - `itemCount`        — how many elements the section holds (skills, specs, files…).
 *  - `items`            — per-element label + size (verbose only; labels are file paths /
 *    synthetic ids such as `spec-0`, never text taken from the content).
 *  - `fingerprint`      — short hash, only a "did this section change between runs" detector.
 *
 * Why there is NO content field, by type: the diff, specs, skills, PR body, intent and
 * plan text can all contain secrets and private code. A type that cannot carry content
 * cannot leak it by accident, however a consumer later copies or serialises it.
 *
 * Who decides "verbose": the SERVER (it owns config and the local-only gate). This core
 * module only computes the metadata; it has no notion of environment or logging.
 *
 * Pure: no I/O, no SDK, no node:* imports.
 */

export interface PromptSectionMeta {
  name: string;
  source: string;
  trust: 'trusted' | 'untrusted';
  chars: number;
  approxTokens: number;
  truncated: boolean;
  itemCount: number;
  items?: { label: string; chars: number }[];
  itemsTruncated?: boolean;
  fingerprint?: string;
}

export interface PromptAssemblyReport {
  model: string;
  mode: 'single-pass' | 'map-reduce';
  chunk: { index: number; count: number; label: string };
  sections: PromptSectionMeta[];
  totalChars: number;
  approxTokens: number;
  tokenEstimate: 'chars/4';
}

const MAX_ITEMS = 50;
const MAX_LABEL_CHARS = 200;
/** Texts shorter than this are not fingerprinted: a short text could be brute-forced from its hash. */
const MIN_FINGERPRINT_CHARS = 64;

/**
 * Token estimate = ceil(chars / 4). An ESTIMATE on purpose: real tokenizers are
 * server adapters (tiktoken); reviewer-core has none and must stay dependency-free.
 */
export function estimateTokens(chars: number): number {
  return Math.ceil(chars / 4);
}

/**
 * FNV-1a 32-bit, 8 hex chars. NOT cryptography — only a "section changed between
 * runs" detector; collisions are acceptable. Returns undefined for short text
 * (<64 chars) because a short secret could be recovered by guessing candidates.
 */
export function fingerprint(text: string): string | undefined {
  if (text.length < MIN_FINGERPRINT_CHARS) return undefined;
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

/** Cap items at 50 and labels at 200 chars; the flag tells readers the list is partial. */
export function capItems(items: { label: string; chars: number }[]): {
  items: { label: string; chars: number }[];
  itemsTruncated?: true;
} {
  const capped = items
    .slice(0, MAX_ITEMS)
    .map((it) => ({ label: it.label.slice(0, MAX_LABEL_CHARS), chars: it.chars }));
  return items.length > MAX_ITEMS ? { items: capped, itemsTruncated: true } : { items: capped };
}

/**
 * Describe one RENDERED block (heading + wrapper included). `rendered` is read only
 * to measure/fingerprint it and is not stored in the result.
 */
export function describeSection(args: {
  name: string;
  source: string;
  trust: 'trusted' | 'untrusted';
  rendered: string;
  truncated?: boolean;
  items?: { label: string; chars: number }[];
  /**
   * Length of the section's own content, without the `## heading` and `<untrusted>` wrapper.
   * The fingerprint threshold is applied to THIS, not to `rendered`: the wrapper adds ~55
   * constant chars, so a short PR title would otherwise cross the 64-char bar and its
   * hash could be brute-forced. Used only for that gate; never copied into the result.
   * Defaults to `rendered.length` for unwrapped sections.
   */
  contentChars?: number;
}): PromptSectionMeta {
  const chars = args.rendered.length;
  const fp =
    (args.contentChars ?? chars) >= MIN_FINGERPRINT_CHARS ? fingerprint(args.rendered) : undefined;
  return {
    name: args.name,
    source: args.source,
    trust: args.trust,
    chars,
    approxTokens: estimateTokens(chars),
    truncated: args.truncated ?? false,
    itemCount: args.items ? args.items.length : 1,
    ...(args.items ? capItems(args.items) : {}),
    ...(fp ? { fingerprint: fp } : {}),
  };
}
