#!/usr/bin/env node
// OPTIONAL, outward-facing: publish the verdict as a GitHub commit status `pr-self-review` on HEAD,
// so branch protection can require it. Runs only when the user explicitly asks (--post-status).
// Refuses unless the report matches the current diff AND the working tree is clean (otherwise the
// status would describe code that is not in the commit).
//
// Usage: node post-status.mjs [--dry-run]
import path from 'node:path';
import { computeDiffHash, currentBranch, listChanges, parseArgs, readJson, repoRoot, resolveBase, sh, stateDir } from './lib.mjs';

const args = parseArgs(process.argv.slice(2));
const root = repoRoot();
const dir = stateDir(root, currentBranch(root));
const report = readJson(path.join(dir, 'report.json'), null);
const die = (m) => { console.error(`post-status: ${m}`); process.exit(1); };

if (!report) die('no report — run /pr-self-review first.');
if (report.mode !== 'full') die('last run was --quick; a status needs a full review.');
const base = resolveBase(root, report.base?.ref);
if (computeDiffHash(root, base.sha, listChanges(root, base.sha)) !== report.diffHash) die('report is stale — re-run /pr-self-review.');
if (sh('git', ['status', '--porcelain'], { cwd: root }).trim()) die('working tree has uncommitted or untracked changes — commit them (and re-run) so the status matches HEAD.');
if (!sh('which', ['gh'], { allowFail: true })) die('GitHub CLI `gh` is not installed (brew install gh && gh auth login).');

const head = sh('git', ['rev-parse', 'HEAD'], { cwd: root }).trim();
const remote = sh('git', ['remote', 'get-url', 'origin'], { cwd: root }).trim();
const m = remote.match(/github\.com[:/]([^/]+)\/(.+?)(?:\.git)?$/);
if (!m) die(`origin is not a GitHub remote: ${remote}`);
const [, owner, repo] = m;
const state = report.verdict === 'PASS' ? 'success' : 'failure';
const description = `${report.verdict}: ${report.counts.critical} critical, ${report.counts.major} major`.slice(0, 140);
const ghArgs = ['api', '-X', 'POST', `repos/${owner}/${repo}/statuses/${head}`, '-f', `state=${state}`, '-f', 'context=pr-self-review', '-f', `description=${description}`];
if (args['dry-run']) { console.log(`would run: gh ${ghArgs.join(' ')}`); process.exit(0); }
sh('gh', ghArgs, { cwd: root });
console.log(`posted pr-self-review=${state} on ${owner}/${repo}@${head.slice(0, 7)} — remember to push this commit.`);
