import type { Skill, SkillType as SkillTypeT, SkillVersion } from '@devdigest/shared';
import { SkillType } from '@devdigest/shared';
import type { SkillRow, SkillVersionRow } from '../../db/rows.js';
import {
  MARKDOWN_EXTENSIONS,
  MAX_UPLOAD_BASE64_CHARS,
  MAX_UPLOAD_BYTES,
  SKILL_BODY_MAX,
  SKILL_CORE_FILE,
  SKILL_DESCRIPTION_MAX,
  SKILL_NAME_MAX,
  ZIP_EXTENSIONS,
} from './constants.js';

/**
 * Pure helpers for the skills module — row ⇄ DTO mapping, the version-bump rule,
 * stats ratios and the import parsing (upload kind, archive entry choice, UTF-8
 * decoding, a minimal frontmatter parser). No I/O.
 */

// ---------------------------------------------------------------- DTOs

/** Values computed on read (never stored) that decorate a Skill DTO. */
export interface SkillComputed {
  agent_count?: number;
  pull_rate?: number | null;
  accept_rate?: number | null;
  body_tokens?: number;
}

export function toSkillDto(row: SkillRow, computed: SkillComputed = {}): Skill {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    type: row.type,
    source: row.source,
    body: row.body,
    enabled: row.enabled,
    version: row.version,
    evidence_files: row.evidenceFiles ?? null,
    ...computed,
  };
}

export function toSkillVersionDto(row: SkillVersionRow): SkillVersion {
  return {
    version: row.version,
    body: row.body,
    message: row.message ?? null,
    created_at: row.createdAt.toISOString(),
  };
}

/** Fields of a PUT that count as content (anything but `enabled`). */
export interface SkillContentPatch {
  name?: string;
  description?: string;
  type?: SkillTypeT;
  body?: string;
}

/** True when the patch changes name / description / type / body → version + 1 and a snapshot. */
export function isSkillContentChange(
  existing: Pick<SkillRow, 'name' | 'description' | 'type' | 'body'>,
  patch: SkillContentPatch,
): boolean {
  return (
    (patch.name !== undefined && patch.name !== existing.name) ||
    (patch.description !== undefined && patch.description !== existing.description) ||
    (patch.type !== undefined && patch.type !== existing.type) ||
    (patch.body !== undefined && patch.body !== existing.body)
  );
}

/** `num / den`, or null when there is nothing to divide by. */
export function ratio(num: number, den: number): number | null {
  return den > 0 ? num / den : null;
}

/** Snapshot message of a restore. */
export function restoredMessage(version: number): string {
  return `Restored from v${version}`;
}

// ---------------------------------------------------------------- import

/** A human-readable reason an upload was rejected (the service maps it to 422). */
export class SkillImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SkillImportError';
  }
}

export type UploadKind = 'markdown' | 'zip';

function lowerExt(filename: string): string {
  const base = baseName(filename).toLowerCase();
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(dot) : '';
}

/** `.md` / `.markdown` → markdown, `.zip` → zip, anything else → null. */
export function uploadKind(filename: string): UploadKind | null {
  const ext = lowerExt(filename);
  if ((MARKDOWN_EXTENSIONS as readonly string[]).includes(ext)) return 'markdown';
  if ((ZIP_EXTENSIONS as readonly string[]).includes(ext)) return 'zip';
  return null;
}

/** Last path segment of a client-supplied name ('/' and '\' both separate). */
export function baseName(name: string): string {
  const parts = name.split(/[\\/]/);
  return parts[parts.length - 1] ?? '';
}

/** Name without its extension — the last-resort skill name. */
export function stem(name: string): string {
  const base = baseName(name);
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(0, dot) : base;
}

const BASE64_RE = /^[A-Za-z0-9+/]*={0,2}$/;

/** Validate and decode the base64 upload. Length is checked before decoding. */
export function decodeUpload(contentBase64: string): Uint8Array {
  if (contentBase64.length > MAX_UPLOAD_BASE64_CHARS) {
    throw new SkillImportError('File is larger than 1 MB');
  }
  if (contentBase64.length % 4 !== 0 || !BASE64_RE.test(contentBase64)) {
    throw new SkillImportError('File content is not valid base64');
  }
  const bytes = new Uint8Array(Buffer.from(contentBase64, 'base64'));
  if (bytes.length > MAX_UPLOAD_BYTES) throw new SkillImportError('File is larger than 1 MB');
  if (bytes.length === 0) throw new SkillImportError('File is empty');
  return bytes;
}

/**
 * An archive entry name that may be treated as the core: no '..' segment, not
 * absolute, no backslash, no NUL, no drive letter. Nothing is ever written to
 * disk; this keeps hostile names out of `core_file` and the choice.
 */
export function isSafeEntryName(name: string): boolean {
  if (name.length === 0) return false;
  if (name.includes('\0') || name.includes('\\')) return false;
  if (name.startsWith('/')) return false;
  if (/^[A-Za-z]:/.test(name)) return false;
  return !name.split('/').some((segment) => segment === '..');
}

/** macOS resource-fork junk: anything under `__MACOSX/` or a `._*` file. */
export function isServiceEntry(name: string): boolean {
  const segments = name.split('/');
  if (segments.includes('__MACOSX')) return true;
  return baseName(name).startsWith('._');
}

function isDirectoryEntry(name: string): boolean {
  return name.endsWith('/');
}

function isMarkdownName(name: string): boolean {
  const lower = name.toLowerCase();
  return MARKDOWN_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

function depth(name: string): number {
  return name.split('/').length - 1;
}

/**
 * Pick the archive's core entry: the shallowest `SKILL.md` (case-insensitive);
 * else the only markdown file; else null. Two candidates at the same depth are
 * ambiguous → null. Unsafe and service entries are never candidates.
 */
export function pickCoreEntry(names: readonly string[]): string | null {
  const candidates = names.filter(
    (n) => isSafeEntryName(n) && !isServiceEntry(n) && !isDirectoryEntry(n),
  );
  const skillFiles = candidates.filter((n) => baseName(n).toLowerCase() === SKILL_CORE_FILE);
  if (skillFiles.length > 0) {
    const minDepth = Math.min(...skillFiles.map(depth));
    const shallowest = skillFiles.filter((n) => depth(n) === minDepth);
    return shallowest.length === 1 ? shallowest[0]! : null;
  }
  const markdown = candidates.filter(isMarkdownName);
  return markdown.length === 1 ? markdown[0]! : null;
}

/** Every listed file except the core, directories and macOS junk — names only. */
export function ignoredEntries(names: readonly string[], core: string): string[] {
  return names.filter((n) => n !== core && !isDirectoryEntry(n) && !isServiceEntry(n));
}

/** Strict UTF-8 → string. Invalid UTF-8 or a NUL byte means binary → rejected. BOM is stripped. */
export function decodeText(bytes: Uint8Array): string {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new SkillImportError('File is not valid UTF-8 text');
  }
  if (text.includes('\0')) throw new SkillImportError('File is binary, not text');
  // TextDecoder already drops a leading BOM by default; keep this for safety.
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

// ---------------------------------------------------------------- frontmatter

export interface Frontmatter {
  /** Top-level scalar keys only. A Map, so keys like `__proto__` are inert. */
  data: Map<string, string>;
  /** Text after the closing fence (the whole text when there is no frontmatter). */
  body: string;
}

const KEY_LINE_RE = /^([A-Za-z_][A-Za-z0-9_-]*)[ \t]*:(?:[ \t]+(.*))?$/;
const BLOCK_RE = /^([|>])([+-]?)(\d?)[+-]?$/;
const FENCE_RE = /^---[ \t]*$/;
const CLOSE_RE = /^(---|\.\.\.)[ \t]*$/;

function unquote(value: string): string {
  const v = value.trim();
  if (v.length >= 2) {
    if (v.startsWith('"') && v.endsWith('"')) {
      return v.slice(1, -1).replace(/\\"/g, '"').replace(/\\n/g, '\n').replace(/\\\\/g, '\\');
    }
    if (v.startsWith("'") && v.endsWith("'")) return v.slice(1, -1).replace(/''/g, "'");
  }
  return v;
}

function indentOf(line: string): number {
  return line.length - line.trimStart().length;
}

/** Fold `>` block lines: single newlines become spaces, blank lines stay as newlines. */
function fold(lines: string[]): string {
  let out = '';
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (line === '') {
      out += '\n';
    } else {
      const prev = lines[i - 1];
      out += i > 0 && prev !== undefined && prev !== '' ? ` ${line}` : line;
    }
  }
  return out;
}

/**
 * Minimal frontmatter parser — deliberately NOT a YAML library. Understands a
 * leading `---` fence, top-level `key: value` (optionally quoted) and `|` / `>`
 * block scalars. Nested maps, lists and continuation lines are skipped.
 */
export function parseFrontmatter(text: string): Frontmatter {
  const data = new Map<string, string>();
  const lines = text.split(/\r?\n/);
  if (lines.length === 0 || !FENCE_RE.test(lines[0]!)) return { data, body: text };
  const close = lines.findIndex((l, i) => i > 0 && CLOSE_RE.test(l));
  if (close === -1) return { data, body: text };

  const fm = lines.slice(1, close);
  let i = 0;
  while (i < fm.length) {
    const line = fm[i]!;
    const m = KEY_LINE_RE.exec(line);
    i++;
    if (!m) continue; // comment, blank, nested or continuation line
    const key = m[1]!;
    const raw = (m[2] ?? '').trim();
    const block = BLOCK_RE.exec(raw);
    if (!block) {
      if (raw !== '' && !raw.startsWith('#')) data.set(key, unquote(raw));
      continue;
    }
    // Block scalar: take following lines that are blank or indented deeper than the key.
    const blockLines: string[] = [];
    while (i < fm.length) {
      const next = fm[i]!;
      if (next.trim() !== '' && indentOf(next) === 0) break;
      blockLines.push(next);
      i++;
    }
    const firstContent = blockLines.find((l) => l.trim() !== '');
    const indent = firstContent ? indentOf(firstContent) : 0;
    const stripped = blockLines.map((l) => (l.trim() === '' ? '' : l.slice(indent).trimEnd()));
    while (stripped.length > 0 && stripped[stripped.length - 1] === '') stripped.pop();
    const value = block[1] === '|' ? stripped.join('\n') : fold(stripped);
    data.set(key, value.trim());
  }
  return { data, body: lines.slice(close + 1).join('\n') };
}

// ---------------------------------------------------------------- parse a skill

export interface ParsedSkill {
  name: string;
  description: string;
  type: SkillTypeT;
  body: string;
  warnings: string[];
}

const HEADING_RE = /^#[ \t]+(.+?)[ \t#]*$/m;

/**
 * Turn an uploaded markdown file into skill fields. name ← frontmatter `name` →
 * first `# heading` → file name; description ← frontmatter (else '' + warning);
 * type ← a valid frontmatter `type` (else 'custom' + warning); body = text after
 * the frontmatter, trimmed (empty → error).
 */
export function parseSkillMarkdown(text: string, filename: string): ParsedSkill {
  const { data, body: rawBody } = parseFrontmatter(text);
  const warnings: string[] = [];
  const body = rawBody.trim();
  if (body === '') throw new SkillImportError('The skill body is empty');

  const fmName = data.get('name')?.trim();
  const heading = HEADING_RE.exec(body)?.[1]?.trim();
  const name = fmName || heading || stem(filename) || 'imported-skill';

  const description = data.get('description')?.trim() ?? '';
  if (description === '') {
    warnings.push('No description in the frontmatter — add a directive description before saving.');
  }

  const rawType = data.get('type')?.trim().toLowerCase();
  const parsedType = SkillType.safeParse(rawType);
  let type: SkillTypeT = 'custom';
  if (parsedType.success) {
    type = parsedType.data;
  } else if (rawType) {
    warnings.push(`Unknown type "${rawType.slice(0, 40)}" — using "custom".`);
  } else {
    warnings.push('No type in the frontmatter — using "custom".');
  }

  if (name.length > SKILL_NAME_MAX) {
    warnings.push(`Name is longer than ${SKILL_NAME_MAX} characters — shorten it before saving.`);
  }
  if (description.length > SKILL_DESCRIPTION_MAX) {
    warnings.push(
      `Description is longer than ${SKILL_DESCRIPTION_MAX} characters — shorten it before saving.`,
    );
  }
  if (body.length > SKILL_BODY_MAX) {
    warnings.push(`Body is longer than ${SKILL_BODY_MAX} characters — shorten it before saving.`);
  }

  return { name, description, type, body, warnings };
}
