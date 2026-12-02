#!/usr/bin/env node
// Step 2 of pr-self-review: tool-based checks for the packages the change touches.
//   typecheck  — tsc --noEmit per touched package             → errors are critical
//   boundaries — dependency-cruiser --ignore-known (server/)   → new violations are critical
//   tests      — vitest, only with --with-tests                → failures are critical
// Reads context.json from collect-diff, writes checks.json. Never modifies source files
// (tsc may refresh its own gitignored *.tsbuildinfo cache — that is not source).
//
// Usage: node .claude/skills/pr-self-review/scripts/run-checks.mjs [--with-tests]
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { currentBranch, parseArgs, readJson, repoRoot, stateDir, writeJson } from './lib.mjs';

const args = parseArgs(process.argv.slice(2));
const root = repoRoot();
const dir = stateDir(root, currentBranch(root));
const context = readJson(path.join(dir, 'context.json'), null);
if (!context) { console.error('context.json missing — run collect-diff.mjs first.'); process.exit(1); }

const TS = /\.(ts|tsx|mts|cts)$|(^|\/)tsconfig[^/]*\.json$|(^|\/)package\.json$/;
const touched = new Set(context.files.filter((f) => TS.test(f.path)).map((f) => f.package));
// server type-checks reviewer-core's raw source and the shared contracts
if (touched.has('reviewer-core')) touched.add('server');

const bin = (pkg, name) => path.join(root, pkg, 'node_modules', '.bin', name);
const run = (pkg, cmd, cmdArgs) => {
  const t0 = Date.now();
  const r = spawnSync(cmd, cmdArgs, { cwd: path.join(root, pkg), encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  return { code: r.status ?? 1, out: `${r.stdout ?? ''}${r.stderr ?? ''}`, ms: Date.now() - t0, error: r.error };
};

const ran = [];
const findings = [];
const finding = (o) => findings.push({ source: 'check', skill: 'pr-self-review', global: true, ...o });

// ── typecheck ──────────────────────────────────────────────────────────────────────────────
for (const pkg of ['client', 'server', 'reviewer-core', 'e2e']) {
  if (!touched.has(pkg)) continue;
  const tsc = bin(pkg, 'tsc');
  const needs = pkg === 'server' ? [tsc, bin('reviewer-core', 'tsc')] : [tsc];
  if (!needs.every(existsSync)) {
    ran.push({ name: 'typecheck', package: pkg, status: 'skipped', summary: `node_modules missing — run the package install (${pkg === 'server' ? 'server: pnpm install; reviewer-core: npm ci' : pkg === 'client' ? 'pnpm install' : 'npm ci'})` });
    continue;
  }
  const r = run(pkg, tsc, ['--noEmit', '-p', 'tsconfig.json']);
  const errors = [];
  for (const line of r.out.split('\n')) {
    const m = line.match(/^(.+?)\((\d+),\d+\): error (TS\d+): (.*)$/);
    if (m) errors.push({ file: path.relative(root, path.resolve(root, pkg, m[1])), line: Number(m[2]), code: m[3], msg: m[4] });
  }
  for (const e of errors.slice(0, 50)) {
    finding({ rule: 'TS-TYPECHECK', severity: 'critical', file: e.file, line: e.line, title: `${e.code}: ${e.msg}`, evidence: `${e.code}:${e.msg}`, fix: 'Fix the type error (main is green in CI, so it comes from this change).' });
  }
  const status = r.code === 0 ? 'pass' : errors.length ? 'fail' : 'error';
  if (status === 'error') {
    finding({ rule: 'TS-TYPECHECK', severity: 'critical', file: `${pkg}/tsconfig.json`, line: null, title: 'tsc exited non-zero without parseable errors', evidence: r.out.slice(0, 500), fix: 'Run the package typecheck by hand and fix the reported problem.' });
  }
  ran.push({ name: 'typecheck', package: pkg, status, ms: r.ms, summary: errors.length ? `${errors.length} error(s)${errors.length > 50 ? ' (first 50 reported)' : ''}` : r.code === 0 ? 'clean' : r.out.slice(0, 300) });
}

// ── architecture boundaries (onion) ────────────────────────────────────────────────────────
if (touched.has('server') || touched.has('reviewer-core') || context.files.some((f) => f.path.startsWith('server/.dependency-cruiser'))) {
  const dc = bin('server', 'depcruise');
  if (!existsSync(dc)) {
    ran.push({ name: 'boundaries', package: 'server', status: 'skipped', summary: 'server/node_modules missing — run pnpm install in server/' });
  } else {
    const r = run('server', dc, ['src', '../reviewer-core/src', '--config', '.dependency-cruiser.cjs', '--ignore-known', '--output-type', 'json']);
    let violations = [];
    let parsed = true;
    try {
      violations = (JSON.parse(r.out.slice(r.out.indexOf('{'))).summary.violations ?? []).filter((v) => v.rule?.severity === 'error' || v.rule?.severity === 'warn');
    } catch { parsed = false; }
    const toRepo = (p) => path.relative(root, path.resolve(root, 'server', p));
    for (const v of violations) {
      finding({
        rule: `ONION-DEPCRUISE:${v.rule.name}`,
        severity: v.rule.severity === 'error' ? 'critical' : 'major',
        file: toRepo(v.from),
        line: null,
        title: `Boundary violation ${v.rule.name}: ${toRepo(v.from)} → ${v.to.includes('node_modules') ? v.to.replace(/.*node_modules\//, '') : toRepo(v.to)}`,
        evidence: `${v.rule.name}|${v.from}|${v.to}`,
        fix: 'Move the code to the right layer (see onion-architecture decision table) — never add it to the known-violations baseline.',
      });
    }
    ran.push({ name: 'boundaries', package: 'server', status: !parsed ? 'error' : violations.length ? 'fail' : 'pass', ms: r.ms, summary: !parsed ? r.out.slice(0, 300) : `${violations.length} new violation(s)` });
    if (!parsed) finding({ rule: 'ONION-DEPCRUISE', severity: 'critical', file: 'server/.dependency-cruiser.cjs', line: null, title: 'dependency-cruiser did not produce a report', evidence: r.out.slice(0, 500), fix: 'Run the boundary check by hand (see onion-architecture → Enforcement).' });
  }
}

// ── tests (opt-in) ─────────────────────────────────────────────────────────────────────────
if (args['with-tests']) {
  const TEST_ARGS = {
    client: ['run'],
    server: ['run', '--exclude', '**/*.it.test.ts'], // integration tests need Docker: CI covers them
    'reviewer-core': ['run', '--passWithNoTests'],
  };
  for (const pkg of Object.keys(TEST_ARGS)) {
    if (!touched.has(pkg)) continue;
    const vt = bin(pkg, 'vitest');
    if (!existsSync(vt)) { ran.push({ name: 'tests', package: pkg, status: 'skipped', summary: 'node_modules missing' }); continue; }
    const r = run(pkg, vt, TEST_ARGS[pkg]);
    const failed = [...r.out.matchAll(/^\s*(?:FAIL|×|✗)\s+(\S+\.test\.tsx?)/gm)].map((m) => m[1]);
    const uniq = [...new Set(failed)];
    for (const t of uniq.length ? uniq : r.code ? [''] : []) {
      finding({ rule: 'TEST-FAILING', severity: 'critical', file: t ? path.relative(root, path.resolve(root, pkg, t)) : `${pkg}/package.json`, line: null, title: t ? `Failing test file ${t}` : 'Test run failed', evidence: `test:${pkg}:${t}`, fix: `Run \`vitest run\` in ${pkg}/ and fix the failure.` });
    }
    ran.push({ name: 'tests', package: pkg, status: r.code === 0 ? 'pass' : 'fail', ms: r.ms, summary: r.code === 0 ? 'green' : `${uniq.length || '?'} failing file(s)` });
  }
}

writeJson(path.join(dir, 'checks.json'), { generatedAt: new Date().toISOString(), diffHash: context.diffHash, withTests: !!args['with-tests'], ran, findings });
for (const c of ran) console.log(`${c.status.padEnd(7)} ${c.name.padEnd(10)} ${c.package.padEnd(13)} ${c.summary ?? ''}${c.ms ? ` (${(c.ms / 1000).toFixed(1)}s)` : ''}`);
if (!ran.length) console.log('no tool checks apply to this change');
