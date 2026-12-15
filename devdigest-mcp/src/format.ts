import type { Agent, ConventionCandidate, FindingRecord, Severity } from '@devdigest/shared';

/** Pure helpers: shape data for a model. No I/O, no SDK, no HTTP. */

// Record<Severity, …> makes the compiler fail when shared adds or drops a severity.
const RANK: Record<Severity, number> = { CRITICAL: 0, WARNING: 1, SUGGESTION: 2 };

export const LIMITS = {
  title: 200,
  conciseText: 350,
  detailedText: 4000,
  agentDescription: 160,
  rule: 500,
} as const;

// Type aliases, not interfaces: they stay assignable to the SDK's open result types.
export type TextBlock = { type: 'text'; text: string };
export type ToolOkResult<T> = { content: TextBlock[]; structuredContent: T; isError?: false };
export type ToolErrorResult = { content: TextBlock[]; isError: true };

/** Success: `structuredContent` plus the same JSON as text for clients that ignore it. */
export function toolOk<T extends Record<string, unknown>>(data: T): ToolOkResult<T> {
  return { content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data };
}

/** Failure: text for the model only. Callers pass a sentence, never a stack or a response body. */
export function toolError(message: string): ToolErrorResult {
  return { content: [{ type: 'text', text: message }], isError: true };
}

/** Cuts to `max` characters; the last one is an ellipsis when something was removed. */
export function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, Math.max(0, max - 1)).trimEnd()}…`;
}

export function severityRank(severity: Severity): number {
  return RANK[severity];
}

/** Total order: severity, file, start line, id. The API gives no order, so pages need one. */
export function sortFindings<T extends Pick<FindingRecord, 'severity' | 'file' | 'start_line' | 'id'>>(
  findings: readonly T[],
): T[] {
  const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
  return [...findings].sort(
    (a, b) =>
      severityRank(a.severity) - severityRank(b.severity) ||
      cmp(a.file, b.file) ||
      a.start_line - b.start_line ||
      cmp(a.id, b.id),
  );
}

export type ResponseFormat = 'concise' | 'detailed';

export interface CompactFinding {
  severity: Severity;
  title: string;
  file: string;
  line: number;
  rationale: string;
  id?: string;
  category?: string;
  confidence?: number;
  end_line?: number;
  suggestion?: string | null;
}

export function compactFinding(f: FindingRecord, format: ResponseFormat = 'concise'): CompactFinding {
  const base = { severity: f.severity, title: clip(f.title, LIMITS.title), file: f.file, line: f.start_line };
  if (format === 'concise') {
    return {
      ...base,
      category: f.category,
      rationale: clip(f.rationale, LIMITS.conciseText),
      ...(f.suggestion ? { suggestion: clip(f.suggestion, LIMITS.conciseText) } : {}),
    };
  }
  return {
    ...base,
    rationale: clip(f.rationale, LIMITS.detailedText),
    id: f.id,
    category: f.category,
    confidence: f.confidence,
    end_line: f.end_line,
    suggestion: f.suggestion == null ? null : clip(f.suggestion, LIMITS.detailedText),
  };
}

export interface CompactAgent {
  id: string;
  name: string;
  description: string;
  model: string;
  enabled: boolean;
}

export function compactAgent(a: Pick<Agent, 'id' | 'name' | 'description' | 'model' | 'enabled'>): CompactAgent {
  return {
    id: a.id,
    name: a.name,
    description: clip(a.description, LIMITS.agentDescription),
    model: a.model,
    enabled: a.enabled,
  };
}

export interface CompactConvention {
  rule: string;
  category?: string;
  file: string;
  line?: number;
  confidence: number;
}

/** The rule and where it shows in the code; the code snippet itself is left out. */
export function compactConvention(c: ConventionCandidate): CompactConvention {
  return {
    rule: clip(c.rule, LIMITS.rule),
    ...(c.category ? { category: c.category } : {}),
    file: c.evidence_path,
    ...(c.evidence_start_line ? { line: c.evidence_start_line } : {}),
    confidence: c.confidence,
  };
}

/** `a, b, c, …` for error texts; never an unbounded list. */
export function listNames(items: readonly string[], max = 20): string {
  if (items.length === 0) return 'none';
  return items.length > max ? `${items.slice(0, max).join(', ')}, …` : items.join(', ');
}
