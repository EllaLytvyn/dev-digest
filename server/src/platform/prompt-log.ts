import type { PromptAssemblyReport, PromptSectionMeta } from '@devdigest/reviewer-core';

/**
 * Prompt-assembly log record: the ONLY shape in which a prompt build may reach logs
 * (pino stdout, RunBus/SSE Live Log).
 *
 * Why an ALLOWLIST projection and not redaction: redaction removes known-bad fields,
 * so a field added to a report tomorrow would leak by default. Here every field of the
 * record is copied by name into a NEW object — nothing is spread — so an unknown key
 * (e.g. a stray `content`) on the input can never reach the output.
 *
 * Why no content: diff, spec, skills, PR body, issue and plan text are untrusted and can
 * hold secrets or private code. `data` of a run event also goes over SSE to the browser,
 * so the record carries sizes and provenance only.
 *
 * Who decides `verbose`: the caller passes `config.promptLog.verbose`, which is already
 * gated to local-only (see local-only.ts). This module trusts that flag and never reads
 * env itself. Even verbose adds only short fingerprints, file paths and per-item sizes.
 *
 * Pure: no pino, no Fastify, no I/O. Only types are imported from reviewer-core.
 */

/** Cap for every free-form string we copy (names, sources, labels): bounds log size. */
const MAX_STR = 200;

export interface PromptLogSection {
  name: string;
  source: string;
  trust: 'trusted' | 'untrusted';
  chars: number;
  approxTokens: number;
  truncated: boolean;
  itemCount: number;
  // verbose only:
  items?: { label: string; chars: number }[];
  itemsTruncated?: boolean;
  fingerprint?: string;
}

export interface PromptLogRecord {
  /** Stable discriminator so log queries can filter on `event: 'prompt_assembly'`. */
  event: 'prompt_assembly';
  /** Which pipeline built the prompt. */
  component: 'review' | 'intent';
  /** Request id of the click/request that started the work; ties intent + N agent runs together. */
  correlationId: string | null;
  /** agent_runs.id — durable key to find the run in DB / trace drawer. */
  runId?: string;
  provider: string;
  model: string;
  mode?: PromptAssemblyReport['mode'];
  chunk?: PromptAssemblyReport['chunk'];
  sections: PromptLogSection[];
  totalChars: number;
  approxTokens: number;
  tokenEstimate: 'chars/4';
  detail: 'basic' | 'verbose';
}

/** What callers hand in: a core report (or the intent equivalent) plus the provider. */
export interface PromptLogInput {
  component: 'review' | 'intent';
  provider: string;
  model: string;
  mode?: PromptAssemblyReport['mode'];
  chunk?: PromptAssemblyReport['chunk'];
  sections: PromptSectionMeta[];
  totalChars: number;
  /** Optional: derived from totalChars when the caller has no report. */
  approxTokens?: number;
  tokenEstimate?: 'chars/4';
}

export interface PromptLogContext {
  correlationId?: string | null;
  runId?: string;
}

const cap = (s: string): string => (s.length > MAX_STR ? s.slice(0, MAX_STR) : s);

function projectSection(s: PromptSectionMeta, verbose: boolean): PromptLogSection {
  const out: PromptLogSection = {
    name: cap(s.name),
    source: cap(s.source),
    trust: s.trust,
    chars: s.chars,
    approxTokens: s.approxTokens,
    truncated: s.truncated,
    itemCount: s.itemCount,
  };
  if (verbose) {
    if (s.items) out.items = s.items.map((i) => ({ label: cap(i.label), chars: i.chars }));
    if (s.itemsTruncated) out.itemsTruncated = true;
    if (s.fingerprint) out.fingerprint = s.fingerprint;
  }
  return out;
}

export function toPromptLogRecord(
  input: PromptLogInput,
  ctx: PromptLogContext,
  opts: { verbose: boolean },
): PromptLogRecord {
  const rec: PromptLogRecord = {
    event: 'prompt_assembly',
    component: input.component,
    correlationId: ctx.correlationId ?? null,
    provider: cap(input.provider),
    model: cap(input.model),
    sections: input.sections.map((s) => projectSection(s, opts.verbose)),
    totalChars: input.totalChars,
    approxTokens: input.approxTokens ?? Math.ceil(input.totalChars / 4),
    tokenEstimate: 'chars/4',
    detail: opts.verbose ? 'verbose' : 'basic',
  };
  if (ctx.runId !== undefined) rec.runId = ctx.runId;
  if (input.mode) rec.mode = input.mode;
  if (input.chunk) rec.chunk = { index: input.chunk.index, count: input.chunk.count, label: cap(input.chunk.label) };
  return rec;
}

/** Thousands separator by hand: toLocaleString() depends on the host locale. */
const group = (n: number): string => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

/** One-line summary for the Live Log (`msg`); content-free like the record itself. */
export function formatPromptLogLine(rec: PromptLogRecord): string {
  const chunk = rec.chunk ? ` · chunk ${rec.chunk.index + 1}/${rec.chunk.count}` : '';
  return (
    `prompt assembly [${rec.component}] — ${rec.sections.length} sections · ` +
    `${group(rec.totalChars)} ch · ~${group(rec.approxTokens)} tok (${rec.tokenEstimate}) · ` +
    `${rec.provider}/${rec.model}${chunk}`
  );
}
