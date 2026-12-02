#!/usr/bin/env node
// Merge/PR gate for pr-self-review. Read-only for code: it reads the last report, re-hashes the
// diff and (only on override) appends a line to overrides.jsonl in the gitignored state dir.
//
//   node gate.mjs          CLI / git pre-push hook: exit 0 = allow, 1 = deny
//   node gate.mjs --hook   Claude Code PreToolUse hook (matcher "Bash"): reads the tool call from
//                          stdin; denies with exit 2.
//
// Decision table:
//   command isn't a push/PR command ......... allow
//   PR_SELF_REVIEW_OVERRIDE set ............. allow (logged with the reason)
//   no report for this branch ............... deny  (run /pr-self-review first)
//   last run was --quick .................... deny
//   verdict BLOCKED ......................... deny  (lists the criticals)
//   verdict INCOMPLETE ...................... deny
//   diff moved since the review (stale) ..... deny
//   PASS + hash matches ..................... allow
//   any internal error ...................... allow (fail-open: never brick the workflow)
//
// Gated commands: git push, gh pr create|merge|ready. `--no-push` stops gating git push.
// Override: export PR_SELF_REVIEW_OVERRIDE="reason" before starting claude / git, or prefix the
// command itself: PR_SELF_REVIEW_OVERRIDE="hotfix: prod down" git push
import { appendFileSync, readFileSync } from 'node:fs';
import path from 'node:path';

const args = new Set(process.argv.slice(2));
const HOOK = args.has('--hook');
const DENY = HOOK ? 2 : 1;

const allow = (msg) => { if (msg) console.error(msg); process.exit(0); };
const deny = (msg) => { console.error(`⛔ pr-self-review gate: ${msg}`); process.exit(DENY); };

let cmd = '';
if (HOOK) {
  try { cmd = String(JSON.parse(readFileSync(0, 'utf8') || '{}')?.tool_input?.command ?? ''); } catch { allow(); }
  const gated = /\bgh\s+pr\s+(create|merge|ready)\b/.test(cmd) || (!args.has('--no-push') && /\bgit\s+push\b/.test(cmd));
  if (!gated) allow();
}

try {
  const lib = await import('./lib.mjs');
  const root = lib.repoRoot();
  const dir = lib.stateDir(root, lib.currentBranch(root));

  // ── override (env of the hook/git process, or an inline assignment in the command) ──────
  const inline = cmd.match(/\bPR_SELF_REVIEW_OVERRIDE=(?:"([^"]*)"|'([^']*)'|(\S+))/);
  const reason = (process.env.PR_SELF_REVIEW_OVERRIDE ?? inline?.[1] ?? inline?.[2] ?? inline?.[3] ?? '').trim();
  if (reason) {
    appendFileSync(path.join(dir, 'overrides.jsonl'), JSON.stringify({ at: new Date().toISOString(), reason, command: cmd || 'git pre-push', head: lib.sh('git', ['rev-parse', 'HEAD'], { cwd: root }).trim() }) + '\n');
    allow(`pr-self-review: overridden — reason: ${reason} (logged to ${path.relative(root, path.join(dir, 'overrides.jsonl'))})`);
  }

  const report = lib.readJson(path.join(dir, 'report.json'), null);
  const hint = 'Run /pr-self-review (or set PR_SELF_REVIEW_OVERRIDE="reason" to bypass, logged).';
  if (!report) deny(`no review on record for this branch.\n   ${hint}`);
  if (report.mode !== 'full') deny(`the last run was --quick (no skill review).\n   ${hint}`);

  if (report.verdict === 'BLOCKED') {
    const list = report.findings.filter((f) => f.severity === 'critical').map((f) => `   - [${f.skill}${f.rule ? ` · ${f.rule}` : ''}] ${f.file ?? ''}${f.line ? `:${f.line}` : ''} — ${f.title}`);
    deny(`BLOCKED by ${list.length} critical finding(s):\n${list.join('\n')}\n   Fix them and re-run /pr-self-review. Report: ${path.relative(root, path.join(dir, 'report.md'))}`);
  }
  if (report.verdict !== 'PASS') deny(`review is ${report.verdict}: ${report.incomplete.join('; ')}\n   ${hint}`);

  const base = lib.resolveBase(root, report.base?.ref);
  const nowHash = lib.computeDiffHash(root, base.sha, lib.listChanges(root, base.sha));
  if (nowHash !== report.diffHash) deny(`the changes differ from what was reviewed (stale review).\n   ${hint} Unchanged files come from cache.`);

  allow(HOOK ? '' : `pr-self-review gate: PASS (diff ${report.diffHash.slice(0, 12)})`);
} catch (err) {
  // fail-open: a bug in the gate must never block git/gh — say so and let the command run
  allow(`pr-self-review gate: internal error, allowing (fail-open): ${err?.message ?? err}`);
}
