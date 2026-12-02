#!/usr/bin/env node
// Record that the author disputes a finding (false positive / accepted risk).
// Appends to .devdigest/self-review/<branch>/dismissed.jsonl; report.mjs then lists it under
// "Dismissed" (with the reason, also in pr-body.md) instead of counting it.
//
// Usage: node dismiss.mjs <finding-id> "<reason>"
import { appendFileSync } from 'node:fs';
import path from 'node:path';
import { currentBranch, parseArgs, readJson, repoRoot, stateDir } from './lib.mjs';

const args = parseArgs(process.argv.slice(2));
const [id, ...reasonParts] = args._;
const reason = (args.reason ?? reasonParts.join(' ')).trim();
if (!id || reason.length < 10) {
  console.error('Usage: dismiss.mjs <finding-id> "<reason, at least 10 characters>"');
  process.exit(1);
}
const root = repoRoot();
const dir = stateDir(root, currentBranch(root));
const report = readJson(path.join(dir, 'report.json'), null);
const finding = report && [...report.findings, ...report.preExisting].find((f) => f.id === id);
if (!finding) {
  console.error(`No finding with id ${id} in the last report. Ids are shown in backticks in report.md.`);
  process.exit(1);
}
appendFileSync(path.join(dir, 'dismissed.jsonl'), JSON.stringify({ id, reason, rule: finding.rule, file: finding.file, severity: finding.severity, at: new Date().toISOString() }) + '\n');
console.log(`dismissed ${id} (${finding.severity} ${finding.rule ?? ''} ${finding.file ?? ''}). Re-run report.mjs to refresh the verdict.`);
