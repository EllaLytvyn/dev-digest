#!/usr/bin/env node
// pr-self-review helper. Read-only for source code: writes only gitignored state —
// .devdigest/self-review/<branch>/ (scope, patches, checks, findings, report) and
// .pr-self-review.json (the verdict the hook reads).
//
//   node checks.mjs      scope [--base <ref>]   diff vs merge-base → buckets + per-bucket patch files
//   node checks.mjs      checks                 deterministic rules (secrets, shared drift, migrations,
//                                               baseline) + typecheck / lint / depcruise / unit tests
//   node checks.mjs      record [--quick]       merge checks + findings.json → verdict, .pr-self-review.json, report.md
//
// The verdict is decided here, not by the model. Scope + skills: routing.md · rules: gate.md.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const git = (args, cwd) => execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 256 << 20, stdio: ['ignore', 'pipe', 'pipe'] });
export const repoRoot = () => git(['rev-parse', '--show-toplevel']).trim();
const readJson = (f, d) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return d; } };

export function stateDir(root) {
  const branch = git(['rev-parse', '--abbrev-ref', 'HEAD'], root).trim().replace(/[^\w.-]+/g, '_');
  const dir = path.join(root, '.devdigest', 'self-review', branch);
  mkdirSync(dir, { recursive: true });
  return dir;
}

export function baseSha(root, ref = 'origin/main') {
  return git(['merge-base', 'HEAD', ref], root).trim();
}

/** All open changes vs base: committed + staged + unstaged (tracked) and untracked files. */
export function changedFiles(root, base) {
  const tracked = git(['diff', '--name-only', '-z', base], root).split('\0').filter(Boolean);
  const untracked = git(['ls-files', '--others', '--exclude-standard', '-z'], root).split('\0').filter(Boolean);
  return [...new Set([...tracked, ...untracked])].sort();
}

/** Hash of every open change — the same diff-hash.sh the hook (check-gate.sh) uses. */
export function diffHash(root, ref = 'origin/main') {
  const script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'diff-hash.sh');
  return execFileSync('bash', [script, ref], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

// Not reviewed by the LLM pass (still covered by the checks): docs, data, generated, do-not-touch.
const SKIP = [/\.md$/, /(^|\/)(pnpm-lock\.yaml|package-lock\.json)$/, /\/vendor\/shared\//, /\/db\/migrations\//,
  /^\.claude\//, /(^|\/)(node_modules|dist|\.next)\//, /\.json$/];
const KEEP_JSON = /(^|\/)(package|tsconfig[^/]*)\.json$/;

const SURFACES = [
  { id: 'ui', match: (f) => f.startsWith('client/') && !/\.test\.tsx?$/.test(f) },
  { id: 'ui-tests', match: (f) => f.startsWith('client/') },
  { id: 'backend', match: (f) => /^(server|reviewer-core|devdigest-mcp)\//.test(f) && !/\.test\.ts$/.test(f) },
  { id: 'backend-tests', match: (f) => /^(server|reviewer-core|devdigest-mcp)\//.test(f) },
  { id: 'e2e', match: (f) => f.startsWith('e2e/') },
  { id: 'infra', match: () => true }, // root scripts, CI workflows, config
];
const MAX_LINES_PER_BUCKET = 1500;

function scope(root, args) {
  const ref = args.includes('--base') ? args[args.indexOf('--base') + 1] : 'origin/main';
  const base = baseSha(root, ref);
  const dir = stateDir(root);
  const files = changedFiles(root, base);
  const reviewable = files.filter((f) => KEEP_JSON.test(f) || !SKIP.some((r) => r.test(f)));
  const untracked = new Set(git(['ls-files', '--others', '--exclude-standard', '-z'], root).split('\0'));

  const patchOf = (f) => {
    if (untracked.has(f)) {
      const body = existsSync(path.join(root, f)) ? readFileSync(path.join(root, f), 'utf8') : '';
      return `--- /dev/null\n+++ b/${f}\n${body.split('\n').map((l) => `+${l}`).join('\n')}\n`;
    }
    return git(['diff', '-U5', base, '--', f], root);
  };

  const buckets = [];
  for (const s of SURFACES) {
    const mine = reviewable.filter((f) => s.match(f) && !buckets.some((b) => b.files.includes(f)));
    let cur = null;
    for (const f of mine) {
      const p = patchOf(f);
      const lines = p.split('\n').filter((l) => /^[+-](?![+-])/.test(l)).length;
      if (!cur || cur.lines + lines > MAX_LINES_PER_BUCKET) {
        cur = { id: `${s.id}-${buckets.filter((b) => b.surface === s.id).length + 1}`, surface: s.id, files: [], lines: 0, patch: '' };
        buckets.push(cur);
      }
      cur.files.push(f); cur.lines += lines; cur.patch += p;
    }
  }
  for (const b of buckets) {
    b.diffFile = path.relative(root, path.join(dir, `diff-${b.id}.patch`));
    writeFileSync(path.join(root, b.diffFile), b.patch);
    delete b.patch;
  }
  const out = { base: { ref, sha: base }, head: git(['rev-parse', 'HEAD'], root).trim(), diffHash: diffHash(root, ref),
    changed: files.length, skipped: files.length - reviewable.length, buckets };
  writeFileSync(path.join(dir, 'scope.json'), JSON.stringify(out, null, 2));
  console.log(`base ${ref}@${base.slice(0, 7)} · changed ${files.length} · skipped (docs/generated/vendor) ${out.skipped}`);
  for (const b of buckets) console.log(`  ${b.id.padEnd(16)} ${String(b.files.length).padStart(3)} files ${String(b.lines).padStart(5)} lines  ${b.diffFile}`);
  if (!buckets.length) console.log('  nothing to review');
}

// Per package: [name, cwd, command, args]. Only packages with changed files run.
const CHECKS = {
  client: [['typecheck', 'pnpm', ['-s', 'typecheck']], ['lint', 'pnpm', ['-s', 'lint']], ['test', 'pnpm', ['exec', 'vitest', 'run']]],
  server: [['typecheck', 'pnpm', ['-s', 'typecheck']], ['lint', 'pnpm', ['-s', 'lint']],
    ['boundaries', 'pnpm', ['exec', 'depcruise', 'src', '../reviewer-core/src', '--config', '.dependency-cruiser.cjs', '--ignore-known']],
    ['test', 'pnpm', ['exec', 'vitest', 'run', '--exclude', '**/*.it.test.ts']]],
  'reviewer-core': [['typecheck', 'npm', ['run', '-s', 'typecheck']], ['test', 'npx', ['vitest', 'run', '--passWithNoTests']]],
  e2e: [['typecheck', 'npm', ['run', '-s', 'typecheck']]],
  'devdigest-mcp': [['typecheck', 'npm', ['run', '-s', 'typecheck']], ['test', 'npx', ['vitest', 'run']]],
};

// ── deterministic rules (no LLM). They also see the files the LLM pass skips. ────────────────
const SECRETS = [
  ['OpenAI/OpenRouter/Anthropic key', /\bsk-(?:or-v1-|ant-|proj-)?[A-Za-z0-9_-]{20,}/],
  ['GitHub token', /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{30,}|\bgithub_pat_[A-Za-z0-9_]{40,}/],
  ['AWS access key', /\bAKIA[0-9A-Z]{16}\b/],
  ['Slack token', /\bxox[abprs]-[A-Za-z0-9-]{10,}/],
  ['Private key block', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
];
const VENDOR = { server: 'server/src/vendor/shared/', client: 'client/src/vendor/shared/' };
const MIG = /^server\/src\/db\/migrations\//;
const BASELINE = 'server/.dependency-cruiser-known-violations.json';

/** Added lines per file as [{ line, text }] (untracked files: every line). */
function addedLines(root, base, file, untracked) {
  if (untracked.has(file)) {
    try { return readFileSync(path.join(root, file), 'utf8').split('\n').map((text, i) => ({ line: i + 1, text })); } catch { return []; }
  }
  const out = [];
  let n = 0;
  for (const l of git(['diff', '-U0', base, '--', file], root).split('\n')) {
    const h = l.match(/^@@ -\d+(?:,\d+)? \+(\d+)/);
    if (h) { n = Number(h[1]); continue; }
    if (l.startsWith('+') && !l.startsWith('+++')) out.push({ line: n++, text: l.slice(1) });
  }
  return out;
}

export function deterministic(root, base) {
  const found = [];
  const notes = [];
  const det = (o) => found.push({ skill: 'pr-self-review', ...o });
  const status = new Map();
  for (const row of git(['diff', '--name-status', '--no-renames', base], root).split('\n').filter(Boolean)) {
    const [s, f] = row.split('\t');
    status.set(f, s[0]);
  }
  const untracked = new Set(git(['ls-files', '--others', '--exclude-standard', '-z'], root).split('\0').filter(Boolean));
  for (const f of untracked) status.set(f, 'A');
  const changed = new Set(status.keys());
  const blob = (ref, f) => { try { return git(['show', `${ref}:${f}`], root); } catch { return null; } };
  const ignores = [];

  for (const [f, s] of status) {
    if (s === 'D') continue;
    // SEC: env/secrets files and secret literals (values are masked, never printed)
    if ((/(^|\/)\.env(\.[^/]*)?$/.test(f) && !/\.env\.(example|sample|template)$/.test(f)) || /(^|\/)secrets\.json$/.test(f)) {
      det({ rule: 'SEC-ENV-FILE', severity: 'critical', file: f, line: null, title: 'Env/secrets file is part of the change', fix: 'Remove it from the change, keep it gitignored, rotate any key it contained.' });
    }
    if (/(^|\/)(pnpm-lock\.yaml|package-lock\.json)$/.test(f)) continue;
    for (const { line, text } of addedLines(root, base, f, untracked)) {
      for (const [label, re] of SECRETS) {
        const m = text.match(re);
        if (m) det({ rule: 'SEC-SECRET-LITERAL', severity: 'critical', file: f, line, title: `${label} literal in added code (${m[0].slice(0, 6)}…)`, fix: 'Remove the literal, rotate the key, read it via SecretsProvider at runtime.' });
      }
      const ig = text.match(/pr-self-review-ignore:\s*(.*)/);
      if (ig && !f.startsWith('.claude/')) ignores.push(`${f}:${line} — ${ig[1].trim() || '(no reason)'}`);
    }
  }

  // DNT: @devdigest/shared is two copies — a one-sided change is contract drift
  const seen = new Set();
  for (const f of changed) {
    const side = Object.keys(VENDOR).find((k) => f.startsWith(VENDOR[k]));
    if (!side) continue;
    const rel = f.slice(VENDOR[side].length);
    if (seen.has(rel)) continue;
    seen.add(rel);
    const otherPath = VENDOR[side === 'server' ? 'client' : 'server'] + rel;
    const a = path.join(root, f), b = path.join(root, otherPath);
    const inSync = existsSync(a) && existsSync(b) && readFileSync(a).equals(readFileSync(b));
    const otherExists = existsSync(b) || blob(base, otherPath) !== null;
    if (otherExists && !changed.has(otherPath) && !inSync) {
      det({ rule: 'DNT-VENDOR-ONE-SIDED', severity: 'critical', file: f, line: null, title: `@devdigest/shared changed on the ${side} side only — ${otherPath} not updated`, fix: 'Apply the same change to both copies (or revert it).' });
    } else {
      det({ rule: 'DNT-VENDOR-COORDINATION', severity: 'major', file: f, line: null, title: '@devdigest/shared is do-not-touch — the change needs coordination', fix: 'Say in the PR description who agreed to the contract change.' });
    }
  }

  // DNT: migrations are generated by drizzle-kit and never edited once added
  const addedSql = [...changed].filter((f) => MIG.test(f) && f.endsWith('.sql') && status.get(f) === 'A');
  for (const f of changed) {
    if (!MIG.test(f) || status.get(f) === 'A') continue;
    if (f.endsWith('meta/_journal.json') && addedSql.length) continue;
    det({ rule: 'DNT-MIGRATION-EDITED', severity: 'critical', file: f, line: null, title: `Existing migration ${status.get(f) === 'D' ? 'deleted' : 'edited'} — applied migrations are immutable`, fix: 'Revert it and add a new migration with `pnpm db:generate`.' });
  }
  if (addedSql.length && !changed.has('server/src/db/migrations/meta/_journal.json')) {
    for (const f of addedSql) det({ rule: 'DNT-MIGRATION-HANDWRITTEN', severity: 'critical', file: f, line: null, title: 'New .sql migration without a drizzle-kit journal entry (hand-written?)', fix: 'Generate it with `pnpm db:generate` from the schema change.' });
  }

  // ONION: the dependency-cruiser baseline may only shrink
  if (changed.has(BASELINE)) {
    const count = (txt) => { try { const j = JSON.parse(txt); return Array.isArray(j) ? j.length : null; } catch { return null; } };
    const now = existsSync(path.join(root, BASELINE)) ? count(readFileSync(path.join(root, BASELINE), 'utf8')) : null;
    const before = count(blob(base, BASELINE) ?? '');
    if (before !== null && now !== null && now > before) {
      det({ rule: 'ONION-BASELINE-GROWN', severity: 'critical', file: BASELINE, line: null, title: `Known-violations baseline grew ${before} → ${now}`, fix: 'Fix the new boundary violation instead of freezing it.' });
    } else if (before === null) notes.push(`${BASELINE} is new in this change — review its ${now ?? '?'} frozen violations by hand.`);
  }
  return { findings: found, notes, ignores };
}

const scopeRef = (dir) => readJson(path.join(dir, 'scope.json'), {})?.base?.ref ?? 'origin/main';

function checks(root) {
  const dir = stateDir(root);
  const base = baseSha(root, scopeRef(dir));
  const det = deterministic(root, base);
  for (const f of det.findings) console.log(`${f.severity === 'critical' ? 'FAIL' : 'warn'}  ${f.rule.padEnd(26)} ${f.file}${f.line ? `:${f.line}` : ''} — ${f.title}`);
  for (const n of det.notes) console.log(`note  ${n}`);
  const files = changedFiles(root, base);
  const pkgs = Object.keys(CHECKS).filter((p) => files.some((f) => f.startsWith(`${p}/`)));
  if (pkgs.includes('reviewer-core') && !pkgs.includes('server')) pkgs.push('server'); // server type-checks reviewer-core src
  // devdigest-mcp parses API responses with the server's vendored contracts
  if (files.some((f) => f.startsWith(VENDOR.server)) && !pkgs.includes('devdigest-mcp')) pkgs.push('devdigest-mcp');
  const ran = [];
  for (const pkg of pkgs) for (const [name, cmd, args] of CHECKS[pkg]) {
    const t = Date.now();
    const r = spawnSync(cmd, args, { cwd: path.join(root, pkg), encoding: 'utf8', maxBuffer: 64 << 20 });
    const ok = r.status === 0;
    ran.push({ pkg, name, ok, ms: Date.now() - t, tail: ok ? '' : `${r.stdout}\n${r.stderr}`.trim().split('\n').slice(-25).join('\n') });
    console.log(`${ok ? 'pass' : 'FAIL'}  ${name.padEnd(10)} ${pkg.padEnd(14)} ${((Date.now() - t) / 1000).toFixed(1)}s`);
    if (!ok) console.log(ran.at(-1).tail.replace(/^/gm, '      '));
  }
  writeFileSync(path.join(dir, 'checks.json'), JSON.stringify({ diffHash: diffHash(root, scopeRef(dir)), ran, ...det }, null, 2));
  process.exitCode = ran.every((c) => c.ok) && !det.findings.some((f) => f.severity === 'critical') ? 0 : 1;
}

function record(root, args) {
  const dir = stateDir(root);
  const quick = args.includes('--quick');
  const scopeJ = readJson(path.join(dir, 'scope.json'), null);
  const checksJ = readJson(path.join(dir, 'checks.json'), null);
  const llm = quick ? { reviewed: [], failed: [], findings: [] } : readJson(path.join(dir, 'findings.json'), { reviewed: [], failed: [], findings: [] });
  const base = baseSha(root, scopeJ?.base?.ref);
  const hash = diffHash(root, scopeJ?.base?.ref);
  const incomplete = [];
  if (!scopeJ || scopeJ.diffHash !== hash) incomplete.push('scope is missing or stale — run `scope` again');
  if (!checksJ || checksJ.diffHash !== hash) incomplete.push('checks are missing or stale — run `checks` again');
  const failedChecks = (checksJ?.ran ?? []).filter((c) => !c.ok);
  const detCritical = (checksJ?.findings ?? []).some((f) => f.severity === 'critical');
  if (!quick && !failedChecks.length && !detCritical) {
    for (const b of scopeJ?.buckets ?? []) if (!llm.reviewed.includes(b.id)) incomplete.push(`bucket ${b.id} was not reviewed`);
  }
  const findings = [...(checksJ?.findings ?? []), ...llm.findings].map((f) => (f.severity === 'critical' && f.verdict === 'REJECTED' ? { ...f, severity: 'major', downgraded: true } : f));
  const blocking = findings.filter((f) => f.severity === 'critical' && !f.preExisting);
  const verdict = failedChecks.length || blocking.length ? 'BLOCKED' : incomplete.length ? 'INCOMPLETE' : 'PASS';

  const count = (s) => findings.filter((f) => f.severity === s && !f.preExisting).length;
  const md = [`# pr-self-review: ${verdict}${quick ? ' (quick — no skill review)' : ''}`,
    `base ${scopeJ?.base?.ref}@${base.slice(0, 7)} · diff ${hash.slice(0, 12)} · critical ${blocking.length} · major ${count('major')} · minor ${count('minor')} · pre-existing ${findings.filter((f) => f.preExisting).length}`, ''];
  if (failedChecks.length) md.push('## Failed checks', ...failedChecks.map((c) => `- ${c.pkg} ${c.name}\n\n\`\`\`\n${c.tail}\n\`\`\``), '');
  if ((failedChecks.length || detCritical) && !quick) md.push('_Skill review skipped: fix the failed checks / deterministic criticals first._', '');
  for (const sev of ['critical', 'major', 'minor']) {
    const list = findings.filter((f) => f.severity === sev && !f.preExisting);
    if (list.length) md.push(`## ${sev} (${list.length})`, ...list.map((f) => `- **[${f.skill}]** ${f.file}${f.line ? `:${f.line}` : ''} — ${f.title}${f.downgraded ? ' _(verifier rejected; downgraded)_' : ''}\n  - fix: ${f.fix}`), '');
  }
  if (checksJ?.ignores?.length) md.push(`## Suppressed (${checksJ.ignores.length}) via pr-self-review-ignore`, ...checksJ.ignores.map((i) => `- ${i}`), '');
  if (checksJ?.notes?.length) md.push('## Notes', ...checksJ.notes.map((n) => `- ${n}`), '');
  if (incomplete.length) md.push('## Incomplete', ...incomplete.map((i) => `- ${i}`), '');
  writeFileSync(path.join(dir, 'report.md'), md.join('\n'));
  // The hook (check-gate.sh) reads this file — gate.md §6.
  writeFileSync(path.join(root, '.pr-self-review.json'), JSON.stringify({ verdict, mode: quick ? 'quick' : 'full', diffHash: hash,
    base: scopeJ?.base, head: git(['rev-parse', 'HEAD'], root).trim(), at: new Date().toISOString(),
    failedChecks: failedChecks.map((c) => `${c.pkg} ${c.name}`), incomplete, findings }, null, 2));
  console.log(md.join('\n'));
  console.log(`\nreport: ${path.relative(root, path.join(dir, 'report.md'))}`);
  process.exitCode = verdict === 'PASS' ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [cmd, ...args] = process.argv.slice(2);
  const root = repoRoot();
  if (cmd === 'scope') scope(root, args);
  else if (cmd === 'checks') checks(root);
  else if (cmd === 'record') record(root, args);
  else { console.error('usage: checks.mjs scope [--base <ref>] | checks | record [--quick]'); process.exitCode = 2; }
}
