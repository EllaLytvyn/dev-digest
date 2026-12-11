#!/usr/bin/env node
// Shared PreToolUse guard for test-writer, architecture-reviewer, plan-verifier and doc-writer.
// Usage (agent frontmatter): node "$CLAUDE_PROJECT_DIR"/.claude/agents/hooks/agent-guard.mjs <policy>
//
// `tools` cannot filter Bash commands or file paths, so each policy states, as data:
//   - which files Write / Edit may touch (allowlist; everything else is denied),
//   - which Bash command groups may run (allowlist; one command, no shell metacharacters).
// Read of secrets is denied for every policy. Other tools pass (the agent's `tools` limits them).
//
// Contract: JSON on stdin ({ tool_name, tool_input, cwd }). Exit 0 = allow; exit 2 = deny with the
// reason on stderr. Fail-closed: unknown policy, missing argument or unparsable input → deny.
// Tests: node --test .claude/agents/hooks/agent-guard.test.mjs
import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const PKGS = '{client,server,reviewer-core,e2e}';

export const POLICIES = {
  'test-writer': {
    write: [
      'client/src/**/*.test.{ts,tsx}',
      'client/src/test/**',
      'server/test/**',
      'server/src/**/*.test.ts',
      'server/src/**/__tests__/**',
      'reviewer-core/test/**',
      'reviewer-core/src/**/*.test.ts',
      `${PKGS}/INSIGHTS.md`,
      'server/src/modules/repo-intel/INSIGHTS.md',
    ],
    writeDeny: ['client/src/test/setup.ts'],
    editOnly: [],
    bash: ['git-ro', 'docker-info', 'test-run', 'typecheck'],
  },
  'architecture-reviewer': {
    write: [],
    writeDeny: [],
    editOnly: [],
    bash: ['git-ro', 'lint-ro', 'depcruise-ro'],
  },
  'plan-verifier': {
    write: [],
    writeDeny: [],
    editOnly: [],
    bash: ['git-ro', 'docker-info', 'test-run', 'typecheck', 'lint-ro', 'depcruise-ro'],
  },
  'doc-writer': {
    // Markdown only.
    write: [
      'docs/**/*.md',
      `${PKGS}/docs/**/*.md`,
      'README.md',
      `${PKGS}/README.md`,
      'server/src/modules/repo-intel/README.md',
      `${PKGS}/INSIGHTS.md`,
      'server/src/modules/repo-intel/INSIGHTS.md',
    ],
    writeDeny: ['docs/plans/**', 'docs/agent-prompts/**', 'docs/improvement-plan.md'],
    editOnly: [`${PKGS}/AGENTS.md`],
    bash: ['git-ro'], // commit messages / blame as a source of rationale
  },
};

// ---------- helpers ----------

function deny(policy, reason) {
  process.stderr.write(
    `⛔ agent-guard[${policy}]: ${reason}\n` +
      '   Do not work around this — report it in your Output.\n',
  );
  process.exit(2);
}

/** Minimal glob → RegExp: `**` (any depth), `*` (one segment), `?`, `{a,b}`. */
export function globToRegExp(glob) {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*') {
      if (glob[i + 1] === '*') {
        if (glob[i + 2] === '/') { re += '(?:.*/)?'; i += 2; } else { re += '.*'; i += 1; }
      } else re += '[^/]*';
    } else if (c === '?') re += '[^/]';
    else if (c === '{') {
      const end = glob.indexOf('}', i);
      re += `(?:${glob.slice(i + 1, end).split(',').map((s) => s.replace(/[.+^$()|[\]\\]/g, '\\$&')).join('|')})`;
      i = end;
    } else re += c.replace(/[.+^$()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`);
}

const matchesAny = (rel, globs) => globs.some((g) => globToRegExp(g).test(rel));

function relPath(root, file) {
  return path.relative(root, path.resolve(root, file)).split(path.sep).join('/');
}

const isOutside = (rel) => rel === '..' || rel.startsWith('../') || path.isAbsolute(rel);

function secretReason(absFile) {
  const base = path.basename(absFile);
  if (/^\.env/.test(base) && !base.endsWith('.example')) return 'secrets file (.env*)';
  if (base === 'secrets.json') return 'secrets file (secrets.json)';
  const devdigestHome = path.join(os.homedir(), '.devdigest') + path.sep;
  if (absFile.startsWith(devdigestHome)) return 'user keys (~/.devdigest/)';
  return null;
}

/** Split a command into words; quotes group words. No expansion is performed. */
export function tokenize(cmd) {
  const out = [];
  let cur = '';
  let quote = null;
  let has = false;
  for (const c of cmd) {
    if (quote) {
      if (c === quote) quote = null; else cur += c;
    } else if (c === '"' || c === "'") { quote = c; has = true; }
    else if (/\s/.test(c)) { if (has || cur) out.push(cur); cur = ''; has = false; }
    else { cur += c; has = true; }
  }
  if (quote) return null; // unbalanced quotes
  if (has || cur) out.push(cur);
  return out;
}

const DEPCRUISE_BASE = ['pnpm', 'exec', 'depcruise', 'src', '../reviewer-core/src', '--config', '.dependency-cruiser.cjs'];
const OUTPUT_TYPES = new Set(['err', 'err-long', 'json', 'text']);

export const BASH_GROUPS = {
  'git-ro': (t) =>
    t[0] === 'git' &&
    ['status', 'diff', 'log', 'show', 'merge-base', 'rev-parse', 'ls-files', 'blame'].includes(t[1]) &&
    !t.some((w) => w === '--output' || w.startsWith('--output=')),
  'docker-info': (t) => t.length === 2 && t[0] === 'docker' && t[1] === 'info',
  'test-run': (t) => {
    const isRun =
      (t[0] === 'pnpm' && t[1] === 'test') ||
      (t[0] === 'pnpm' && t[1] === 'exec' && t[2] === 'vitest' && t[3] === 'run') ||
      (t[0] === 'npm' && t[1] === 'test') ||
      (t[0] === 'npm' && t[1] === 'run' && t[2] === 'test');
    const banned = (w) =>
      w === '-u' || w === '-w' || /^--(update|watch|outputFile)(=|$)/.test(w);
    return isRun && !t.some(banned);
  },
  typecheck: (t) =>
    (t.length === 2 && t[0] === 'pnpm' && t[1] === 'typecheck') ||
    (t.length === 3 && t[0] === 'npm' && t[1] === 'run' && t[2] === 'typecheck'),
  'lint-ro': (t) => t.length === 2 && t[0] === 'pnpm' && t[1] === 'lint',
  'depcruise-ro': (t) => {
    if (t.length < DEPCRUISE_BASE.length || DEPCRUISE_BASE.some((w, i) => t[i] !== w)) return false;
    const rest = t.slice(DEPCRUISE_BASE.length);
    for (let i = 0; i < rest.length; i++) {
      const w = rest[i];
      if (w === '--ignore-known') continue;
      if (w === '--output-type' && OUTPUT_TYPES.has(rest[i + 1])) { i++; continue; }
      if (w.startsWith('--output-type=') && OUTPUT_TYPES.has(w.slice(14))) continue;
      if (w === '--affected' && rest[i + 1] && !rest[i + 1].startsWith('-')) { i++; continue; }
      if (w.startsWith('--affected=') && w.length > 11) continue;
      return false;
    }
    return true;
  },
};

/** Returns a deny reason or null. Allowed shape: [cd "<dir in repo>" && ]<one allowed command>. */
export function checkBash(cmd, groups, root) {
  if (!groups.length) return 'Bash is not available to this agent';
  if (/[\n\r;|<>`$]/.test(cmd)) return 'one command only: no ; | < > ` $ or newlines (no pipes, redirects, substitution)';
  let rest = cmd.trim();
  const cd = rest.match(/^cd\s+("[^"]*"|'[^']*'|[^\s&]+)\s*&&\s*(.*)$/s);
  if (cd) {
    const dir = cd[1].replace(/^["']|["']$/g, '');
    if (isOutside(relPath(root, dir))) return `cd outside the repository (${dir})`;
    rest = cd[2];
  }
  if (rest.includes('&')) return 'only one `cd <dir> &&` prefix is allowed';
  const t = tokenize(rest);
  if (!t || !t.length) return 'could not parse the command';
  const ok = groups.find((g) => BASH_GROUPS[g](t));
  return ok ? null : `command not in this agent's allowlist (${groups.join(', ')})`;
}

// ---------- main ----------

function main() {
  const policyName = process.argv[2];
  let input;
  try {
    input = JSON.parse(readFileSync(0, 'utf8'));
  } catch {
    deny(policyName ?? '?', 'could not parse the hook input.');
  }
  const policy = POLICIES[policyName];
  if (!policy) deny(policyName ?? '?', `unknown or missing policy "${policyName ?? ''}".`);

  const tool = input.tool_name ?? '';
  const args = input.tool_input ?? {};
  const root = path.resolve(process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd());

  if (tool === 'Read' || tool === 'Write' || tool === 'Edit') {
    const file = args.file_path;
    if (typeof file !== 'string' || !file) deny(policyName, 'missing file_path.');
    const abs = path.resolve(root, file);
    const secret = secretReason(abs);
    if (secret) deny(policyName, `${tool} on a ${secret}.`);
    if (tool === 'Read') process.exit(0);

    const rel = relPath(root, file);
    if (isOutside(rel)) deny(policyName, `${tool} outside the project (${file}).`);
    if (matchesAny(rel, policy.writeDeny)) deny(policyName, `${tool} on \`${rel}\` is not allowed for this agent.`);
    if (matchesAny(rel, policy.write)) process.exit(0);
    if (tool === 'Edit' && matchesAny(rel, policy.editOnly)) process.exit(0);
    deny(policyName, `${tool} on \`${rel}\` is outside this agent's writable paths.`);
  }

  if (tool === 'Bash') {
    const reason = checkBash(String(args.command ?? ''), policy.bash, root);
    if (reason) deny(policyName, reason);
    process.exit(0);
  }

  process.exit(0);
}

// Run only as a script, not when imported by the tests (path contains spaces → compare via URL).
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
