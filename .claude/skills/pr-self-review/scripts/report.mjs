#!/usr/bin/env node
// Step 4 of pr-self-review: merge deterministic + tool + skill findings, keep only what the
// change introduced, apply dismissals, decide the verdict, write the report and refresh the cache.
// The verdict is computed HERE, deterministically — never by the model.
//
// Inputs (in .devdigest/self-review/<branch>/):
//   context.json        from collect-diff.mjs (required)
//   checks.json         from run-checks.mjs
//   findings.llm.json   written by the orchestrator: { reviewedBuckets, failedBuckets, findings }
//   dismissed.jsonl     from dismiss.mjs
// Usage: node .claude/skills/pr-self-review/scripts/report.mjs [--quick]
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  SEVERITIES, currentBranch, findingId, parseArgs, readJson, repoRoot, severityRank, stateDir, writeJson,
} from './lib.mjs';

const args = parseArgs(process.argv.slice(2));
const quick = !!args.quick;
const root = repoRoot();
const dir = stateDir(root, currentBranch(root));
const context = readJson(path.join(dir, 'context.json'), null);
if (!context) { console.error('context.json missing — run collect-diff.mjs first.'); process.exit(1); }
const checks = readJson(path.join(dir, 'checks.json'), null);
const llm = quick ? null : readJson(path.join(dir, 'findings.llm.json'), null);
const dismissed = new Map();
const dismissFile = path.join(dir, 'dismissed.jsonl');
if (existsSync(dismissFile)) {
  for (const line of readFileSync(dismissFile, 'utf8').split('\n').filter(Boolean)) {
    try { const d = JSON.parse(line); dismissed.set(d.id, d); } catch { /* skip malformed line */ }
  }
}

const incomplete = [];
if (checks && checks.diffHash !== context.diffHash) incomplete.push('checks.json is from a different diff — re-run run-checks.mjs');
if (!checks) incomplete.push('tool checks did not run (run-checks.mjs)');
for (const c of checks?.ran ?? []) if (c.status === 'skipped' || c.status === 'error') incomplete.push(`${c.name} ${c.package}: ${c.status} — ${c.summary}`);
// fail-fast: a deterministic/tool critical already blocks, so the skill review may be skipped
const hardCritical = [...context.deterministic, ...(checks?.findings ?? [])].some((f) => f.severity === 'critical');
const failFast = !quick && !llm && hardCritical && context.buckets.length > 0;
if (!quick && !failFast && context.buckets.length) {
  if (!llm) incomplete.push(`skill review did not run (${context.buckets.length} bucket(s) pending)`);
  else {
    const done = new Set(llm.reviewedBuckets ?? []);
    const missing = context.buckets.filter((b) => !done.has(b.id)).map((b) => b.id);
    if (missing.length) incomplete.push(`skill review missing for: ${missing.join(', ')}`);
  }
}

// ── normalise ──────────────────────────────────────────────────────────────────────────────
const filesByPath = new Map(context.files.map((f) => [f.path, f]));
const norm = (f, source) => {
  const severity = SEVERITIES.includes(String(f.severity).toLowerCase()) ? String(f.severity).toLowerCase() : 'minor';
  const out = { source, ...f, severity, file: f.file ? String(f.file).replace(/^\.\//, '') : null, line: Number.isInteger(f.line) ? f.line : null };
  if (source === 'skill' && severity === 'critical') {
    if (f.verdict === 'REJECTED') { out.severity = 'major'; out.note = `downgraded by verifier: ${f.verifierNote ?? 'not confirmed'}`; }
    else if (f.verdict !== 'CONFIRMED') out.unverified = true;
  }
  out.id = f.id ?? findingId(out);
  return out;
};
const all = [
  ...context.deterministic.map((f) => norm(f, 'deterministic')),
  ...(checks?.findings ?? []).map((f) => norm(f, 'check')),
  ...(quick ? [] : context.cachedFindings.map((f) => norm(f, 'skill'))),
  ...(llm?.findings ?? []).map((f) => norm(f, 'skill')),
];

// ids must be unique: the same rule + quote can occur twice in one file (e.g. two identical tsc errors)
const seenIds = new Map();
for (const f of all) {
  const n = (seenIds.get(f.id) ?? 0) + 1;
  seenIds.set(f.id, n);
  if (n > 1 && f.line !== null) f.id = `${f.id}-${n}`;
}

// ── scope: only what this change introduced counts ─────────────────────────────────────────
const TOLERANCE = 3;
const inScope = (f) => {
  if (f.source === 'deterministic' || f.global) return true;
  if (f.preExisting === true) return false;
  const file = filesByPath.get(f.file);
  if (!file) return false; // file not in the diff
  if (file.newFile || f.line === null) return true;
  return file.touched.some(([a, b]) => f.line >= a - TOLERANCE && f.line <= b + TOLERANCE);
};

// ── dedupe: same place → one entry, highest severity first, others listed ──────────────────
all.sort((a, b) => severityRank(a.severity) - severityRank(b.severity));
const merged = [];
const byKey = new Map();
for (const f of all) {
  const key = f.line !== null ? `${f.file}:${f.line}` : `${f.file}|${f.rule}`;
  const near = f.line !== null ? [`${f.file}:${f.line - 1}`, `${f.file}:${f.line + 1}`].map((k) => byKey.get(k)).find(Boolean) : null;
  const host = byKey.get(key) ?? (near && near.rule === f.rule ? near : null);
  if (host && host.id !== f.id) { (host.alsoReportedBy ??= []).push({ skill: f.skill, rule: f.rule, severity: f.severity, title: f.title }); continue; }
  if (host) continue; // exact duplicate (e.g. cached + fresh)
  byKey.set(key, f);
  merged.push(f);
}

const counted = [];
const preExisting = [];
const dismissedList = [];
for (const f of merged) {
  if (dismissed.has(f.id)) dismissedList.push({ ...f, dismissal: dismissed.get(f.id) });
  else if (inScope(f)) counted.push(f);
  else preExisting.push(f);
}
const count = (s) => counted.filter((f) => f.severity === s).length;
const criticals = counted.filter((f) => f.severity === 'critical');
const verdict = criticals.length ? 'BLOCKED' : incomplete.length ? 'INCOMPLETE' : 'PASS';

// ── cache: store post-verification findings per (skill, file) for reviewed buckets ─────────
if (llm) {
  const cacheFile = path.join(dir, 'cache.json');
  const cache = readJson(cacheFile, { entries: {} });
  const reviewed = new Set(llm.reviewedBuckets ?? []);
  for (const b of context.buckets.filter((x) => reviewed.has(x.id))) {
    for (const p of b.files) {
      const key = context.cacheKeys[`${b.skill}|${p}`];
      if (!key) continue;
      cache.entries[key] = { at: new Date().toISOString(), findings: (llm.findings ?? []).filter((f) => f.skill === b.skill && f.file === p) };
    }
  }
  // keep the cache bounded
  const keys = Object.keys(cache.entries);
  if (keys.length > 5000) for (const k of keys.sort((a, b) => cache.entries[a].at.localeCompare(cache.entries[b].at)).slice(0, keys.length - 5000)) delete cache.entries[k];
  writeJson(cacheFile, cache);
}

// ── write report ───────────────────────────────────────────────────────────────────────────
const skillsRun = Object.fromEntries(Object.entries(context.routes).map(([s, l]) => [s, l.length]));
const report = {
  version: 1,
  verdict,
  mode: quick ? 'quick' : 'full',
  failFast,
  generatedAt: new Date().toISOString(),
  diffHash: context.diffHash,
  base: context.base,
  head: context.head,
  counts: Object.fromEntries(SEVERITIES.map((s) => [s, count(s)])),
  incomplete,
  findings: counted,
  preExisting,
  dismissed: dismissedList,
  checks: checks?.ran ?? [],
  skillsRun,
  unmappedSkills: context.unmappedSkills,
  warnings: context.warnings,
  stats: context.stats,
};
writeJson(path.join(dir, 'report.json'), report);

const loc = (f) => (f.file ? `${f.file}${f.line ? `:${f.line}` : ''}` : '—');
const md = [];
md.push(`# PR Self Review — ${verdict}${quick ? ' (quick: no skill review)' : failFast ? ' (fail-fast: skill review skipped)' : ''}`);
md.push('');
md.push(`critical ${count('critical')} · major ${count('major')} · minor ${count('minor')} · nit ${count('nit')} · pre-existing ${preExisting.length} · dismissed ${dismissedList.length}`);
md.push(`base \`${context.base.ref}@${context.base.sha.slice(0, 7)}\` · head \`${context.head.sha.slice(0, 7)}\` (${context.head.branch}) · ${context.stats.files} files (+${context.stats.added} −${context.stats.deleted}) · diff \`${context.diffHash.slice(0, 12)}\``);
md.push('');
md.push(`**Checks:** ${(checks?.ran ?? []).map((c) => `${c.name}/${c.package} ${c.status}`).join(' · ') || 'none'}`);
md.push(`**Skills:** ${Object.entries(skillsRun).map(([s, n]) => `${s} (${n})`).join(' · ') || 'none'}${context.cacheHits ? ` · ${context.cacheHits} file review(s) from cache` : ''}`);
if (incomplete.length) { md.push(''); md.push('**Incomplete:**'); for (const i of incomplete) md.push(`- ${i}`); }
if (context.unmappedSkills.length) md.push(`\n**Unmapped skills** (not reviewed — add to routing.json): ${context.unmappedSkills.join(', ')}`);
for (const w of context.warnings) md.push(`\n> ${w}`);
for (const sev of SEVERITIES) {
  const list = counted.filter((f) => f.severity === sev);
  if (!list.length) continue;
  md.push('');
  md.push(`## ${sev.toUpperCase()} (${list.length})`);
  list.forEach((f, i) => {
    md.push(`${i + 1}. \`${f.id}\` **[${f.skill}${f.rule ? ` · ${f.rule}` : ''}]** ${loc(f)} — ${f.title}${f.unverified ? ' _(unverified)_' : ''}`);
    if (f.failure && sev === 'critical') md.push(`   - failure: ${f.failure}`);
    if (f.fix) md.push(`   - fix: ${f.fix}`);
    if (f.note) md.push(`   - note: ${f.note}`);
    if (f.alsoReportedBy?.length) md.push(`   - also: ${f.alsoReportedBy.map((a) => `${a.skill}/${a.rule} (${a.severity})`).join(', ')}`);
  });
}
if (preExisting.length) {
  md.push('');
  md.push(`## Pre-existing (${preExisting.length}) — outside the changed lines, does not block`);
  for (const f of preExisting.slice(0, 30)) md.push(`- \`${f.id}\` [${f.skill} · ${f.severity}] ${loc(f)} — ${f.title}`);
  if (preExisting.length > 30) md.push(`- … ${preExisting.length - 30} more in report.json`);
}
if (dismissedList.length) {
  md.push('');
  md.push(`## Dismissed (${dismissedList.length})`);
  for (const f of dismissedList) md.push(`- \`${f.id}\` [${f.severity}] ${loc(f)} — ${f.title} · reason: ${f.dismissal.reason}`);
}
md.push('');
if (failFast) md.push(`Skill review was skipped because deterministic/tool checks already found a critical. Fix those and re-run for the full review (${context.buckets.length} bucket(s) pending).\n`);
md.push(verdict === 'PASS' ? 'Ready to open a PR.' : verdict === 'BLOCKED' ? 'Do not open/merge the PR: fix every critical, then re-run `/pr-self-review` (only changed files are re-reviewed).' : 'Not a pass: the review is incomplete — fix the reasons above and re-run.');
writeFileSync(path.join(dir, 'report.md'), md.join('\n') + '\n');

// PR-description section (the orchestrator prepends its own "what changed" summary)
const body = [];
body.push('## Self-review (`/pr-self-review`)');
body.push('');
body.push(`**${verdict}** · critical ${count('critical')} · major ${count('major')} · minor ${count('minor')} · diff \`${context.diffHash.slice(0, 12)}\``);
body.push(`Checks: ${(checks?.ran ?? []).map((c) => `${c.name}/${c.package} ${c.status}`).join(', ') || 'none'}`);
body.push(`Skills: ${Object.keys(skillsRun).join(', ') || 'none'}`);
const majors = counted.filter((f) => f.severity === 'major');
if (majors.length) { body.push(''); body.push('Open major findings (not blocking):'); for (const f of majors) body.push(`- ${loc(f)} — ${f.title}`); }
if (dismissedList.length) { body.push(''); body.push('Dismissed by the author:'); for (const f of dismissedList) body.push(`- ${f.severity} ${loc(f)} — ${f.title} · reason: ${f.dismissal.reason}`); }
writeFileSync(path.join(dir, 'pr-body.md'), body.join('\n') + '\n');

console.log(md.join('\n'));
console.log(`\nreport: ${path.relative(root, path.join(dir, 'report.md'))} · pr body: ${path.relative(root, path.join(dir, 'pr-body.md'))}`);
process.exitCode = verdict === 'PASS' ? 0 : 1;
