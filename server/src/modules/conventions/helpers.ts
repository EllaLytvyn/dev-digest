import type { ConventionCandidate, ConventionScan, ConventionSkillDraft } from '@devdigest/shared';
import type { ConventionRow, RepoRow } from '../../db/rows.js';
import type { ExtractedCandidate } from './schema.js';
import {
  DEFAULT_CATEGORY,
  DRAFT_SKILL_NAME,
  MAX_CANDIDATES,
  MAX_CATEGORY_CHARS,
  MAX_RULE_CHARS,
  MAX_SNIPPET_LINES,
  MIN_SNIPPET_CHARS,
  SAME_RULE_SIMILARITY,
} from './constants.js';

/**
 * Pure helpers for the conventions module: which configs count, how a snippet is
 * located in a file, dedupe, DTOs and the skill body. No I/O.
 */

// ---------------------------------------------------------------- input files

const CONFIG_RE =
  /^(\.eslintrc(\.(json|js|cjs|mjs|ya?ml))?|eslint\.config\.(js|mjs|cjs|ts)|tsconfig(\.[\w-]+)?\.json|jsconfig\.json|\.prettierrc(\.(json|js|cjs|mjs|ya?ml|toml))?|prettier\.config\.(js|mjs|cjs|ts)|\.editorconfig|biome\.jsonc?)$/;

/** eslint / tsconfig / prettier (and editorconfig / biome) config file names. */
export function isConfigFile(baseName: string): boolean {
  return CONFIG_RE.test(baseName);
}

/** First `max` characters, cut at a line end so no half line reaches the model. */
export function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.lastIndexOf('\n', max);
  return `${text.slice(0, cut > 0 ? cut : max)}\n… (truncated)`;
}

// ---------------------------------------------------------------- evidence

export interface Evidence {
  path: string;
  /** The real lines of the file, not the model's copy. */
  snippet: string;
  startLine: number;
  endLine: number;
}

const squash = (line: string) => line.trim().replace(/\s+/g, ' ');

/** Remove the indentation shared by all non-blank lines. */
function dedent(lines: string[]): string {
  const indents = lines.filter((l) => l.trim() !== '').map((l) => l.length - l.trimStart().length);
  const min = indents.length > 0 ? Math.min(...indents) : 0;
  return lines.map((l) => l.slice(min).trimEnd()).join('\n');
}

/**
 * Find `snippet` in `content`, ignoring indentation, spacing and blank lines. The
 * first and last line may be quoted partially; everything between must match whole
 * lines in order. Null = not there (or too short to prove anything).
 */
export function locateSnippet(
  content: string,
  snippet: string,
): { startLine: number; endLine: number; snippet: string } | null {
  const wanted = snippet.split(/\r?\n/).map(squash).filter((l) => l !== '');
  if (wanted.join('').replace(/\s/g, '').length < MIN_SNIPPET_CHARS) return null;

  const fileLines = content.split(/\r?\n/);
  const lines = fileLines
    .map((text, i) => ({ no: i + 1, text: squash(text) }))
    .filter((l) => l.text !== '');
  const last = wanted.length - 1;
  const matches = (have: string, want: string, k: number) => {
    if (last === 0) return have.includes(want);
    if (k === 0) return have.endsWith(want);
    if (k === last) return have.startsWith(want);
    return have === want;
  };

  for (let i = 0; i + last < lines.length; i++) {
    if (!wanted.every((w, k) => matches(lines[i + k]!.text, w, k))) continue;
    const startLine = lines[i]!.no;
    const endLine = Math.min(lines[i + last]!.no, startLine + MAX_SNIPPET_LINES - 1);
    return { startLine, endLine, snippet: dedent(fileLines.slice(startLine - 1, endLine)) };
  }
  return null;
}

// ---------------------------------------------------------------- candidates

export interface VerifiedCandidate {
  rule: string;
  category: string;
  confidence: number;
  evidence: Evidence;
}

export function cleanRule(rule: string): string {
  return rule.replace(/\s+/g, ' ').replace(/^[-*#\s]+/, '').trim().slice(0, MAX_RULE_CHARS).trim();
}

export function cleanCategory(category: string): string {
  const clean = category
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .slice(0, MAX_CATEGORY_CHARS)
    .trim();
  return clean || DEFAULT_CATEGORY;
}

/** 0..1; a model that answers in percent (85) is read as 0.85. */
export function cleanConfidence(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const scaled = value > 1 && value <= 100 ? value / 100 : value;
  return Math.min(1, Math.max(0, scaled));
}

/** Undo what models add to a path: `file:`, `./`, backticks, a trailing `:12-20`. */
export function cleanPath(path: string): string {
  return path
    .trim()
    .replace(/^`|`$/g, '')
    .replace(/^file:(\/\/)?/, '')
    .replace(/^\.?\//, '')
    .replace(/:\d+(-\d+)?$/, '');
}

/** A path as a prompt label: the repo is untrusted, so it can't close the label's quotes. */
export function pathLabel(path: string): string {
  return path.replace(/["<>\r\n]/g, '_');
}

/**
 * Keep only candidates whose file was sent to the model AND contains the snippet.
 * No model involved. `files`: path → full content.
 */
export function verifyCandidates(
  raw: readonly ExtractedCandidate[],
  files: ReadonlyMap<string, string>,
): { verified: VerifiedCandidate[]; dropped: number } {
  const verified: VerifiedCandidate[] = [];
  for (const c of raw) {
    const path = cleanPath(c.evidence_path);
    const content = files.get(path);
    const rule = cleanRule(c.rule);
    if (content === undefined || rule === '') continue;
    const found = locateSnippet(content, c.evidence_snippet);
    if (!found) continue;
    verified.push({
      rule,
      category: cleanCategory(c.category),
      confidence: cleanConfidence(c.confidence),
      evidence: { path, ...found },
    });
  }
  return { verified, dropped: raw.length - verified.length };
}

// ---------------------------------------------------------------- dedupe

function words(rule: string): Set<string> {
  return new Set(rule.toLowerCase().match(/[\p{L}\p{N}_]{3,}/gu) ?? []);
}

export function isSameRule(a: string, b: string): boolean {
  if (squash(a).toLowerCase() === squash(b).toLowerCase()) return true;
  const A = words(a);
  const B = words(b);
  if (A.size === 0 || B.size === 0) return false;
  let common = 0;
  for (const w of A) if (B.has(w)) common++;
  return common / (A.size + B.size - common) >= SAME_RULE_SIMILARITY;
}

/** The part of a stored row that dedupe looks at. */
export type DecidedConvention = Pick<
  ConventionRow,
  'rule' | 'evidencePath' | 'evidenceSnippet' | 'evidenceStartLine' | 'evidenceEndLine'
>;

/** Same file and the same code (text, so it survives moved lines) or overlapping lines. */
function isSameEvidence(e: Evidence, d: DecidedConvention): boolean {
  if (e.path !== d.evidencePath) return false;
  if (d.evidenceSnippet !== null && squash(e.snippet) === squash(d.evidenceSnippet)) return true;
  if (d.evidenceStartLine === null || d.evidenceEndLine === null) return false;
  return e.startLine <= d.evidenceEndLine && d.evidenceStartLine <= e.endLine;
}

/** Best first, without repeats of each other or of anything already accepted / rejected. */
export function selectNew(
  verified: readonly VerifiedCandidate[],
  decided: readonly DecidedConvention[],
): VerifiedCandidate[] {
  const out: VerifiedCandidate[] = [];
  for (const c of [...verified].sort((a, b) => b.confidence - a.confidence)) {
    if (out.length >= MAX_CANDIDATES) break;
    if (decided.some((d) => isSameRule(c.rule, d.rule) || isSameEvidence(c.evidence, d))) continue;
    if (out.some((o) => isSameRule(o.rule, c.rule))) continue;
    out.push(c);
  }
  return out;
}

// ---------------------------------------------------------------- DTOs

export function toCandidateDto(row: ConventionRow): ConventionCandidate {
  return {
    id: row.id,
    rule: row.rule,
    category: row.category,
    evidence_path: row.evidencePath ?? '',
    evidence_snippet: row.evidenceSnippet ?? '',
    evidence_start_line: row.evidenceStartLine,
    evidence_end_line: row.evidenceEndLine,
    evidence_sha: row.evidenceSha,
    confidence: row.confidence ?? 0,
    accepted: row.accepted,
    rejected: row.rejected,
  };
}

export function toScanDto(repo: RepoRow): ConventionScan | null {
  if (!repo.conventionsScannedAt) return null;
  return {
    scanned_at: repo.conventionsScannedAt.toISOString(),
    sample_files: repo.conventionsSampleFiles ?? 0,
  };
}

// ---------------------------------------------------------------- skill draft

/** `path:25` or `path:33-36`. */
export function evidenceRef(row: ConventionRow): string {
  const { evidencePath, evidenceStartLine: start, evidenceEndLine: end } = row;
  if (start === null) return evidencePath ?? '';
  return end === null || end === start ? `${evidencePath}:${start}` : `${evidencePath}:${start}-${end}`;
}

/** One skill from accepted rows; rules of one category share a heading. */
export function buildSkillDraft(rows: readonly ConventionRow[], repoFullName: string): ConventionSkillDraft {
  const groups = new Map<string, ConventionRow[]>();
  for (const row of rows) {
    const key = row.category ?? DEFAULT_CATEGORY;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  const sections = [...groups].map(([category, items]) => {
    const rules = items.map((r) => `${r.rule}\nDetected in \`${evidenceRef(r)}\`.`);
    return `## ${category}\n${rules.join('\n\n')}`;
  });
  const n = rows.length;
  return {
    name: DRAFT_SKILL_NAME,
    description: `${n} house ${n === 1 ? 'convention' : 'conventions'} extracted from ${repoFullName}`,
    body: [
      `# ${DRAFT_SKILL_NAME}`,
      'House conventions detected in this repo. Flag changes that violate any rule below and cite the offending `file:line`.',
      ...sections,
    ].join('\n\n'),
    evidence_files: [...new Set(rows.map((r) => r.evidencePath).filter((p): p is string => !!p))],
    ids: rows.map((r) => r.id),
  };
}
