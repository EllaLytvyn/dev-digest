#!/usr/bin/env node
// Step 1 of pr-self-review: collect every local change vs the base, run the cheap deterministic
// checks, route changed files to review skills and build review buckets (skipping cache hits).
// Writes only to .devdigest/self-review/<branch>/. Never touches the code.
//
// Usage (from anywhere in the repo):
//   node .claude/skills/pr-self-review/scripts/collect-diff.mjs [--base <ref>] [--full]
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  SKILL_DIR, baseBlob, computeDiffHash, currentBranch, dirHash, fileDiff, listChanges, matchesAny,
  parseArgs, parseHunks, readJson, repoRoot, resolveBase, sh, sha256, stateDir, workBlobs, writeJson,
} from './lib.mjs';

const args = parseArgs(process.argv.slice(2));
const root = repoRoot();
const branch = currentBranch(root);
const dir = stateDir(root, branch);
const routing = JSON.parse(readFileSync(path.join(SKILL_DIR, 'routing.json'), 'utf8'));
const base = resolveBase(root, args.base);
const headSha = sh('git', ['rev-parse', 'HEAD'], { cwd: root }).trim();

const files = listChanges(root, base.sha);
const diffHash = computeDiffHash(root, base.sha, files);
const blobs = workBlobs(root, files.map((f) => f.path));
const warnings = [];
const deterministic = [];

// ── per-file diff, touched lines, added lines ──────────────────────────────────────────────
const fileDiffs = new Map();
for (const f of files) {
  const text = fileDiff(root, base.sha, f);
  const { touched, added } = parseHunks(text);
  fileDiffs.set(f.path, text);
  f.touched = touched;
  f.addedLines = added; // stripped before writing context.json
  f.newFile = f.status === 'A';
  f.workBlob = blobs.get(f.path);
  f.baseBlob = f.newFile ? 'ABSENT' : baseBlob(root, base.sha, f.oldPath ?? f.path);
}
const changed = new Set(files.map((f) => f.path));
const det = (o) => deterministic.push({ source: 'deterministic', skill: 'pr-self-review', ...o });

// ── SEC: secrets and env files (values are masked, never printed) ──────────────────────────
const SECRET_PATTERNS = [
  ['OpenAI/OpenRouter/Anthropic key', /\bsk-(?:or-v1-|ant-|proj-)?[A-Za-z0-9_-]{20,}/],
  ['GitHub token', /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{30,}|\bgithub_pat_[A-Za-z0-9_]{40,}/],
  ['AWS access key', /\bAKIA[0-9A-Z]{16}\b/],
  ['Slack token', /\bxox[abprs]-[A-Za-z0-9-]{10,}/],
  ['Private key block', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
];
for (const f of files) {
  if (/(^|\/)\.env(\.[^/]*)?$/.test(f.path) && !/\.env\.(example|sample|template)$/.test(f.path) && f.status !== 'D') {
    det({ rule: 'SEC-ENV-FILE', severity: 'critical', file: f.path, line: null, title: 'Env file is part of the change', evidence: f.path, fix: 'Remove it from the change and keep it gitignored; rotate any key it contained.' });
  }
  if (/(^|\/)secrets\.json$/.test(f.path) && f.status !== 'D') {
    det({ rule: 'SEC-ENV-FILE', severity: 'critical', file: f.path, line: null, title: 'secrets.json is part of the change', evidence: f.path, fix: 'Secrets live only in ~/.devdigest/secrets.json, never in the repo.' });
  }
  for (const { line, text } of f.addedLines) {
    for (const [label, re] of SECRET_PATTERNS) {
      const m = text.match(re);
      if (!m) continue;
      const masked = m[0].slice(0, 6) + '…';
      det({ rule: 'SEC-SECRET-LITERAL', severity: 'critical', file: f.path, line, title: `${label} literal in added code (${masked})`, evidence: `${f.path}:${line}:${sha256(m[0]).slice(0, 8)}`, fix: 'Remove the literal, rotate the key, read it through SecretsProvider / env at runtime.' });
    }
  }
}

// ── DNT: do-not-touch zones ────────────────────────────────────────────────────────────────
const VENDOR = { server: 'server/src/vendor/shared/', client: 'client/src/vendor/shared/' };
const seenVendor = new Set();
for (const f of files) {
  const side = Object.keys(VENDOR).find((k) => f.path.startsWith(VENDOR[k]));
  if (!side) continue;
  const rel = f.path.slice(VENDOR[side].length);
  if (seenVendor.has(rel)) continue;
  seenVendor.add(rel);
  const other = side === 'server' ? 'client' : 'server';
  const otherPath = VENDOR[other] + rel;
  const otherAbs = path.join(root, otherPath);
  const otherExists = existsSync(otherAbs) || baseBlob(root, base.sha, otherPath) !== 'ABSENT';
  const thisAbs = path.join(root, f.path);
  const inSync = existsSync(otherAbs) && existsSync(thisAbs) && readFileSync(otherAbs).equals(readFileSync(thisAbs));
  if (otherExists && !changed.has(otherPath) && !inSync) {
    det({ rule: 'DNT-VENDOR-ONE-SIDED', severity: 'critical', file: f.path, line: f.touched[0]?.[0] ?? null, title: `@devdigest/shared changed on the ${side} side only — ${otherPath} not updated`, evidence: `${f.path}|${otherPath}`, fix: 'Shared contracts have two copies (server + client); apply the same change to both, or explain in the PR why only one side needs it and dismiss.' });
  } else {
    det({ rule: 'DNT-VENDOR-COORDINATION', severity: 'major', file: f.path, line: null, title: '@devdigest/shared is a do-not-touch zone — needs coordination', evidence: `vendor:${rel}`, fix: 'Mention the contract change and who agreed to it in the PR description.' });
  }
}

const MIG = /^server\/src\/db\/migrations\//;
const addedSql = files.filter((f) => MIG.test(f.path) && f.path.endsWith('.sql') && f.status === 'A');
const journalChanged = changed.has('server/src/db/migrations/meta/_journal.json');
for (const f of files) {
  if (!MIG.test(f.path) && !(f.oldPath && MIG.test(f.oldPath))) continue;
  const isJournal = f.path.endsWith('meta/_journal.json');
  if (f.status !== 'A' && !(isJournal && addedSql.length)) {
    det({ rule: 'DNT-MIGRATION-EDITED', severity: 'critical', file: f.path, line: f.touched[0]?.[0] ?? null, title: `Existing migration ${f.status === 'D' ? 'deleted' : 'edited'} — applied migrations are immutable`, evidence: `migration:${f.oldPath ?? f.path}:${f.status}`, fix: 'Revert it and add a new migration with `pnpm db:generate` instead.' });
  }
}
for (const f of addedSql) {
  if (!journalChanged) {
    det({ rule: 'DNT-MIGRATION-HANDWRITTEN', severity: 'critical', file: f.path, line: null, title: 'New .sql migration without a drizzle-kit journal entry (hand-written?)', evidence: `migration-journal:${f.path}`, fix: 'Generate migrations with `pnpm db:generate` from the schema change; do not hand-write them.' });
  }
}

// ── ONION: dependency-cruiser baseline may only shrink ─────────────────────────────────────
const BASELINE = 'server/.dependency-cruiser-known-violations.json';
const countViolations = (txt) => { try { const j = JSON.parse(txt); return Array.isArray(j) ? j.length : null; } catch { return null; } };
const baselineNow = existsSync(path.join(root, BASELINE)) ? readFileSync(path.join(root, BASELINE), 'utf8') : null;
if (changed.has(BASELINE) && baselineNow) {
  const before = sh('git', ['show', `${base.sha}:${BASELINE}`], { cwd: root, allowFail: true });
  const nNow = countViolations(baselineNow);
  const nBefore = before ? countViolations(before) : null;
  if (nBefore !== null && nNow !== null && nNow > nBefore) {
    det({ rule: 'ONION-BASELINE-GROWN', severity: 'critical', file: BASELINE, line: null, title: `Known-violations baseline grew ${nBefore} → ${nNow}`, evidence: `baseline:${nBefore}->${nNow}`, fix: 'Fix the new boundary violation instead of freezing it; the baseline may only shrink.' });
  } else if (nBefore === null) {
    warnings.push(`${BASELINE} is new in this change (no base version to compare) — review its contents by hand.`);
  }
}
if (baselineNow) {
  const frozen = new Set((JSON.parse(baselineNow) || []).map((v) => `server/${v.from}`.replace('server/../', '')));
  for (const f of files) {
    if (frozen.has(f.path) && f.status !== 'D') {
      det({ rule: 'ONION-BOY-SCOUT', severity: 'minor', file: f.path, line: null, title: 'Touched a file with a frozen boundary violation — fix it in this PR (boy-scout rule)', evidence: `boyscout:${f.path}`, fix: 'See .claude/skills/onion-architecture/references/layer-map.md for how to fix it, then regenerate the baseline.' });
    }
  }
}

// ── TEST: new logic without a test change next to it ───────────────────────────────────────
const LOGIC = [
  'server/src/modules/**/{service,helpers,status,run-executor,diff-loader}.ts',
  'server/src/modules/**/*.service.ts',
  'reviewer-core/src/**/*.ts',
  'client/src/**/{helpers,model}.ts',
  'client/src/**/use*.ts',
];
const NOT_LOGIC = ['**/*.test.ts', '**/*.d.ts', '**/types.ts', '**/constants.ts', '**/index.ts', 'reviewer-core/src/llm/**'];
const changedTests = files.filter((f) => /\.(it\.)?test\.tsx?$/.test(f.path) && f.status !== 'D').map((f) => f.path);
for (const f of files) {
  if (f.status === 'D' || f.added < 10 || !matchesAny(f.path, LOGIC) || matchesAny(f.path, NOT_LOGIC)) continue;
  const d = path.posix.dirname(f.path);
  const stem = path.posix.basename(f.path).replace(/\.tsx?$/, '');
  const mod = f.path.match(/^server\/src\/modules\/([^/]+)\//)?.[1];
  const hasTest = changedTests.some((t) =>
    path.posix.dirname(t) === d ||
    t.startsWith(`${d}/__tests__/`) ||
    (t.startsWith(`${f.package}/test/`) && (t.includes(stem) || (mod && t.includes(mod)))),
  );
  if (!hasTest) {
    det({ rule: 'TEST-MISSING', severity: 'major', file: f.path, line: null, title: `+${f.added} lines of logic without a test change next to it`, evidence: `test-missing:${f.path}`, fix: 'Add or update a test for the new behaviour (TESTING.md: one happy path + the edge that matters).' });
  }
}

// ── routing: changed files → review skills ─────────────────────────────────────────────────
const skillsRoot = path.join(root, '.claude', 'skills');
const installed = readdirSync(skillsRoot, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);
const unmappedSkills = installed.filter((s) => !(s in routing.reviewSkills) && !(s in routing.notReviewSkills));
const missingSkills = Object.keys(routing.reviewSkills).filter((s) => !s.startsWith('@') && !installed.includes(s));
for (const s of missingSkills) warnings.push(`routing.json maps skill "${s}" but .claude/skills/${s} does not exist — skipped.`);

const isCode = (p) => routing.codeExtensions.some((ext) => p.endsWith(ext));
const reviewable = files.filter((f) => f.status !== 'D' && !f.binary && isCode(f.path));
const routes = {};
const refsHash = dirHash(path.join(SKILL_DIR, 'references'));
const skillHashes = {};
for (const [skill, rule] of Object.entries(routing.reviewSkills)) {
  if (missingSkills.includes(skill)) continue;
  skillHashes[skill] = sha256(skill.startsWith('@') ? 'synthetic' : dirHash(path.join(skillsRoot, skill)), refsHash);
  const content = [...(rule.contentAnywhere ?? [])].map((r) => new RegExp(r));
  const required = [...(rule.requireContent ?? [])].map((r) => new RegExp(r));
  for (const f of reviewable) {
    if (matchesAny(f.path, rule.exclude)) continue;
    const byPath = matchesAny(f.path, rule.paths);
    const texts = f.addedLines.map((l) => l.text);
    // content triggers only inside packages: root files (.claude/, docs/, CI) are routed by path only
    const byContent = !byPath && f.package !== 'root' && content.length > 0 && texts.some((t) => content.some((re) => re.test(t)));
    if (!byPath && !byContent) continue;
    if (required.length && !texts.some((t) => required.some((re) => re.test(t)))) continue;
    (routes[skill] ??= []).push({ path: f.path, why: byPath ? 'path' : 'content' });
  }
}

// ── cache + buckets ────────────────────────────────────────────────────────────────────────
const cacheFile = path.join(dir, 'cache.json');
const cache = args.full ? { entries: {} } : readJson(cacheFile, { entries: {} });
const byPath = new Map(files.map((f) => [f.path, f]));
const cachedFindings = [];
const cacheKeys = {};
const buckets = [];
let cacheHits = 0;
const bucketsDir = path.join(dir, 'buckets');
rmSync(bucketsDir, { recursive: true, force: true });
mkdirSync(bucketsDir, { recursive: true });

for (const [skill, entries] of Object.entries(routes)) {
  const misses = [];
  for (const { path: p } of entries) {
    const f = byPath.get(p);
    const key = sha256(skillHashes[skill], p, f.baseBlob, f.workBlob);
    cacheKeys[`${skill}|${p}`] = key;
    const hit = cache.entries[key];
    if (hit) { cacheHits++; cachedFindings.push(...hit.findings.map((x) => ({ ...x, cached: true }))); } else misses.push(f);
  }
  // group misses by package, then chunk by changed lines
  const byPkg = new Map();
  for (const f of misses) byPkg.set(f.package, [...(byPkg.get(f.package) ?? []), f]);
  for (const [pkg, list] of byPkg) {
    list.sort((a, b) => a.path.localeCompare(b.path));
    let chunk = [];
    let lines = 0;
    const flush = () => {
      if (!chunk.length) return;
      const id = `${skill.replace('@', '')}--${pkg}--${buckets.filter((b) => b.skill === skill && b.package === pkg).length + 1}`;
      const diffFile = path.join(bucketsDir, `${id}.diff`);
      writeFileSync(diffFile, chunk.map((f) => fileDiffs.get(f.path)).join('\n'));
      const rule = routing.reviewSkills[skill];
      buckets.push({
        id,
        skill,
        package: pkg,
        files: chunk.map((f) => f.path),
        lines,
        diffFile: path.relative(root, diffFile),
        skillFile: skill.startsWith('@') ? path.relative(root, path.join(SKILL_DIR, rule.instructions)) : `.claude/skills/${skill}/SKILL.md`,
        skillDir: skill.startsWith('@') ? null : `.claude/skills/${skill}`,
        packageContext: (routing.packageContext[pkg] ?? []).filter((p) => existsSync(path.join(root, p))),
      });
      chunk = [];
      lines = 0;
    };
    for (const f of list) {
      const n = f.added + f.deleted;
      if (lines && lines + n > routing.maxLinesPerBucket) flush();
      chunk.push(f);
      lines += n;
    }
    flush();
  }
}

// ── estimate + write context ───────────────────────────────────────────────────────────────
const totalLines = files.reduce((s, f) => s + f.added + f.deleted, 0);
if (totalLines > 1500) warnings.push(`Large change: ${totalLines} changed lines. Consider splitting the PR — reviews (human and AI) degrade past ~400 lines.`);
const sizeOf = (rel) => { try { return readFileSync(path.join(root, rel)).length; } catch { return 0; } };
const approxTokens = buckets.reduce((s, b) => s + Math.round((sizeOf(b.skillFile) + sizeOf(b.diffFile) * 2 + b.packageContext.reduce((a, p) => a + sizeOf(p), 0)) / 4) + 6000, 0);

const context = {
  version: 1,
  generatedAt: new Date().toISOString(),
  base,
  head: { sha: headSha, branch },
  diffHash,
  stats: { files: files.length, added: files.reduce((s, f) => s + f.added, 0), deleted: files.reduce((s, f) => s + f.deleted, 0), byPackage: Object.fromEntries([...new Set(files.map((f) => f.package))].map((p) => [p, files.filter((f) => f.package === p).length])) },
  files: files.map(({ addedLines, ...rest }) => rest),
  deterministic,
  routes,
  unmappedSkills,
  buckets,
  cacheKeys,
  cachedFindings,
  cacheHits,
  // small change → the orchestrator reviews inline (no subagent overhead); otherwise fan out
  reviewMode: buckets.length === 0 ? 'none' : new Set(buckets.flatMap((b) => b.files)).size <= (routing.inlineMaxFiles ?? 3) ? 'inline' : 'fanout',
  estimate: { subagents: buckets.length, approxTokens },
  warnings,
};
writeJson(path.join(dir, 'context.json'), context);

// ── human summary ──────────────────────────────────────────────────────────────────────────
const out = [];
out.push(`pr-self-review · collect`);
out.push(`base ${base.ref}@${base.sha.slice(0, 7)} (merge-base; run \`git fetch\` first if origin/main is stale) · head ${headSha.slice(0, 7)} · branch ${branch}`);
out.push(`files ${context.stats.files} (+${context.stats.added} −${context.stats.deleted}) · ${Object.entries(context.stats.byPackage).map(([k, v]) => `${k} ${v}`).join(', ')}`);
out.push(`deterministic findings: ${deterministic.length} (critical ${deterministic.filter((d) => d.severity === 'critical').length})`);
out.push(`skills routed: ${Object.entries(routes).map(([s, l]) => `${s}(${l.length})`).join(' ') || '— (no reviewable code files)'}`);
out.push(`buckets to review: ${buckets.length} (${context.reviewMode}) · cache hits: ${cacheHits} · ≈${Math.round(approxTokens / 1000)}k input tokens`);
if (unmappedSkills.length) out.push(`UNMAPPED skills (add to routing.json): ${unmappedSkills.join(', ')}`);
for (const w of warnings) out.push(`warning: ${w}`);
out.push(`context: ${path.relative(root, path.join(dir, 'context.json'))}`);
console.log(out.join('\n'));
