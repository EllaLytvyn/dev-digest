import type { RepoRef } from '@devdigest/shared';
import {
  BRANCH_PREFIXES,
  DOC_DIR_SEGMENTS,
  DOC_EXTENSIONS,
  MAX_EXTERNAL_URLS,
  MAX_INLINE_PLAN_BODY_CHARS,
  MAX_ISSUES,
  MAX_ISSUE_BODY_CHARS,
  MAX_REF_FILES,
  MAX_REF_FILE_CHARS,
  MAX_REFS_TOTAL_CHARS,
  NOTE_EXTERNAL_NOT_FETCHED,
  NOTE_ISSUE_UNAVAILABLE,
  NOTE_PATH_NOT_FOUND,
} from './constants.js';

/** Pure parsing and resolving of what a PR description points at. No I/O of its own. */

export interface ParsedReferences {
  issues: number[];
  /** Repo-relative plan/spec paths, already validated. */
  paths: string[];
  /** External http(s) URLs as `origin + pathname` (no query, no fragment) — never fetched. */
  external: string[];
}

const URL_RE = /https?:\/\/[^\s)>\]"'<]+/gi;
const BARE_PATH_RE = /(?<![\w./@-])[\w./@-]+\.(?:md|mdx|txt|rst|adoc)(?![\w-])/gi;
const CLOSING_ISSUE_RE = /\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s*:?\s+#(\d{1,9})\b/gi;
const BARE_ISSUE_RE = /(?<![\w&/#])#(\d{1,9})\b/g;

/** One path segment after decoding: the bare-path alphabet only. Anything else (quotes, <, >,
 *  spaces, newlines) could break the `<untrusted source="plan:…">` label the path ends up in. */
const SAFE_SEGMENT_RE = /^[\w.@-]+$/;

/** A path is accepted only when it is repo-relative, traversal-free, in a safe alphabet and inside a doc directory. */
export function normalizeDocPath(raw: string): string | null {
  let p = raw;
  try {
    p = decodeURIComponent(p);
  } catch {
    /* keep the raw text */
  }
  p = p.split('#')[0]!.split('?')[0]!;
  if (p.startsWith('./')) p = p.slice(2);
  if (!p || p.includes('\0') || p.includes('\\') || p.startsWith('/')) return null;
  const segments = p.split('/');
  if (segments.some((s) => s === '.' || s === '..' || !SAFE_SEGMENT_RE.test(s))) return null;
  const file = segments[segments.length - 1]!.toLowerCase();
  if (!DOC_EXTENSIONS.some((ext) => file.endsWith(ext))) return null;
  const dirs = segments.slice(0, -1).map((s) => s.toLowerCase());
  if (!dirs.some((d) => DOC_DIR_SEGMENTS.includes(d))) return null;
  return segments.join('/');
}

/** `blob/<ref>/<path>` → `<path>`; a ref is one segment, or two after a known branch prefix. */
function pathFromBlob(rest: string[]): string {
  const refLen = rest.length > 1 && BRANCH_PREFIXES.includes(rest[0]!.toLowerCase()) ? 2 : 1;
  return rest.slice(refLen).join('/');
}

function trimUrl(url: string): string {
  return url.replace(/[.,;:!?]+$/, '');
}

function pushUnique<T>(list: T[], value: T, max: number): void {
  if (list.length < max && !list.includes(value)) list.push(value);
}

export function parseReferences(body: string | null | undefined, repo: RepoRef): ParsedReferences {
  const text = (body ?? '').slice(0, MAX_INLINE_PLAN_BODY_CHARS);
  const out: ParsedReferences = { issues: [], paths: [], external: [] };
  const sameRepo = `${repo.owner}/${repo.name}`.toLowerCase();

  for (const m of text.matchAll(CLOSING_ISSUE_RE)) pushUnique(out.issues, Number(m[1]), MAX_ISSUES);

  for (const m of text.matchAll(URL_RE)) {
    let url: URL;
    try {
      url = new URL(trimUrl(m[0]));
    } catch {
      continue;
    }
    const segs = url.pathname.split('/').filter(Boolean);
    const isSameRepo =
      url.hostname.toLowerCase() === 'github.com' && `${segs[0]}/${segs[1]}`.toLowerCase() === sameRepo;
    if (isSameRepo && segs[2] === 'blob') {
      const p = normalizeDocPath(pathFromBlob(segs.slice(3)));
      if (p) pushUnique(out.paths, p, MAX_REF_FILES);
    } else if (isSameRepo && segs[2] === 'issues' && /^\d+$/.test(segs[3] ?? '')) {
      pushUnique(out.issues, Number(segs[3]), MAX_ISSUES);
    } else {
      pushUnique(out.external, url.origin + url.pathname, MAX_EXTERNAL_URLS);
    }
  }

  const noUrls = text.replace(URL_RE, ' ');
  for (const m of noUrls.matchAll(BARE_ISSUE_RE)) pushUnique(out.issues, Number(m[1]), MAX_ISSUES);
  for (const m of noUrls.matchAll(BARE_PATH_RE)) {
    const p = normalizeDocPath(m[0]);
    if (p) pushUnique(out.paths, p, MAX_REF_FILES);
  }
  return out;
}

// ---------- resolving ----------

export interface ResolvedIssue {
  number: number;
  title: string;
  body: string;
}

export interface ResolvedDoc {
  path: string;
  content: string;
  /** Where the text came from: the PR's own commit, or the clone's working tree. */
  source: 'pr-head' | 'working-tree';
}

export interface ResolvedReferences {
  issues: ResolvedIssue[];
  docs: ResolvedDoc[];
  /** Deterministic notes for what could not be used (shown on the card as-is). */
  unavailable: string[];
  /** True when any text was cut to fit a limit. */
  truncated: boolean;
}

export interface ReferencePorts {
  getIssue(n: number): Promise<{ title: string; body?: string | null } | null>;
  /** Reads a file at the PR's head commit (a plan added in this very PR). May throw. */
  readFileAtPrHead(path: string): Promise<string>;
  /** Reads from the clone's working tree. `null` = refused or missing. May throw. */
  readFile(path: string): Promise<string | null>;
}

/** Never throws: every failure becomes a note in `unavailable`. */
export async function resolveReferences(
  refs: ParsedReferences,
  ports: ReferencePorts,
): Promise<ResolvedReferences> {
  const res: ResolvedReferences = { issues: [], docs: [], unavailable: [], truncated: false };
  let budget = MAX_REFS_TOTAL_CHARS;

  const take = (text: string, cap: number): string => {
    const limit = Math.max(0, Math.min(cap, budget));
    const clipped = text.length > limit ? text.slice(0, limit) : text;
    if (clipped.length < text.length) res.truncated = true;
    budget -= clipped.length;
    return clipped;
  };

  for (const n of refs.issues.slice(0, MAX_ISSUES)) {
    try {
      const issue = await ports.getIssue(n);
      if (!issue) {
        res.unavailable.push(`#${n} — ${NOTE_ISSUE_UNAVAILABLE}`);
        continue;
      }
      res.issues.push({ number: n, title: issue.title, body: take(issue.body ?? '', MAX_ISSUE_BODY_CHARS) });
    } catch {
      res.unavailable.push(`#${n} — ${NOTE_ISSUE_UNAVAILABLE}`);
    }
  }

  for (const path of refs.paths.slice(0, MAX_REF_FILES)) {
    const found = await readDoc(path, ports);
    if (!found) {
      res.unavailable.push(`${path} — ${NOTE_PATH_NOT_FOUND}`);
      continue;
    }
    res.docs.push({ path, source: found.source, content: take(found.content, MAX_REF_FILE_CHARS) });
  }

  for (const url of refs.external) res.unavailable.push(`${url} — ${NOTE_EXTERNAL_NOT_FETCHED}`);
  return res;
}

async function readDoc(
  path: string,
  ports: ReferencePorts,
): Promise<{ content: string; source: ResolvedDoc['source'] } | null> {
  try {
    const content = await ports.readFileAtPrHead(path);
    if (content.trim()) return { content, source: 'pr-head' };
  } catch {
    /* fall back to the working tree */
  }
  try {
    const content = await ports.readFile(path);
    if (content && content.trim()) return { content, source: 'working-tree' };
  } catch {
    /* reported as not found */
  }
  return null;
}
