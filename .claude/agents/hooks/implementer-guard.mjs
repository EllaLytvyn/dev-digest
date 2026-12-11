#!/usr/bin/env node
// PreToolUse hook for the `implementer` subagent (wired in .claude/agents/implementer.md).
// `tools` cannot filter Bash commands or file paths, so this script enforces the hard limits:
// no git history/remote changes, no dependency installs, no local DB writes, no network, and no
// edits to secrets, migrations, agent/skill config, AGENTS.md, root configs, lockfiles, package.json.
// INSIGHTS.md stays writable: the implementer records lessons there via engineering-insights.
//
// Contract: JSON on stdin ({ tool_name, tool_input, cwd }). Exit 0 = allow; exit 2 = deny, the
// stderr message is shown to the agent. Fail-closed: input it cannot parse is denied.
import { readFileSync } from 'node:fs';
import path from 'node:path';

function deny(reason) {
  process.stderr.write(
    `⛔ implementer-guard: ${reason}\n` +
      '   Do not work around this. Stop and report it under "Блокер" in the Implementation Report.\n',
  );
  process.exit(2);
}

let input;
try {
  input = JSON.parse(readFileSync(0, 'utf8'));
} catch {
  deny('could not parse the hook input.');
}

const tool = input.tool_name ?? '';
const args = input.tool_input ?? {};
const root = path.resolve(process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd());

// Paths the implementer may never write (relative to the repo root, forward slashes).
const PROTECTED_FILES = new Set([
  'AGENTS.md', 'CLAUDE.md',
  'package.json', 'pnpm-lock.yaml', 'package-lock.json', 'yarn.lock',
  '.pr-self-review.json', '.dependency-cruiser.cjs',
]);
// Root/package configs: tsconfig*.json, *.config.{js,mjs,cjs,ts,mts,cts,json}.
const CONFIG_FILE = /^tsconfig.*\.json$|\.config\.(?:[mc]?[jt]s|json)$/;

function protectedPathReason(rel) {
  const base = path.posix.basename(rel);
  if (rel === '..' || rel.startsWith('../') || path.isAbsolute(rel)) return 'path is outside the project';
  if (/^\.env/.test(base) || base === 'secrets.json') return 'secrets file';
  if (rel.startsWith('.claude/')) return 'agent / skill / hook config';
  if (rel.startsWith('.devdigest/')) return 'review state is read-only for the implementer';
  if (rel.startsWith('docs/plans/')) return 'plans are written by the planner only';
  if (rel.includes('src/db/migrations/')) return 'migrations are generated with `pnpm db:generate`, never hand-edited';
  if (PROTECTED_FILES.has(base)) return `${base} is not the implementer's to change`;
  if (CONFIG_FILE.test(base)) return 'root / package configs are not in any task\'s Owned paths';
  return null;
}

if (tool === 'Edit' || tool === 'Write') {
  const file = args.file_path;
  if (typeof file !== 'string' || !file) deny('missing file_path.');
  const rel = path.relative(root, path.resolve(root, file)).split(path.sep).join('/');
  const reason = protectedPathReason(rel);
  if (reason) deny(`${tool} on \`${rel}\` — ${reason}.`);
  process.exit(0);
}

if (tool === 'Bash') {
  const cmd = String(args.command ?? '');
  const RULES = [
    [/\bgit\s+(?:-C\s+(?:"[^"]*"|'[^']*'|\S+)\s+)?(?:-c\s+\S+\s+)*(?:commit|push|pull|fetch|reset|checkout|switch|restore|clean|stash|rebase|merge|cherry-pick|revert|tag|add|rm|mv|am|apply|worktree|remote|config|branch\s+-[dDmMf])\b/,
      'git commands that change history, the index, branches or remotes — leave changes in the working tree'],
    [/(^|[\s;&|(])gh\s/, 'GitHub CLI'],
    [/\b(?:pnpm|npm|yarn|bun)\s+(?:add|install|i|ci|remove|rm|uninstall|un|update|up|upgrade|link|dlx|create)\b/,
      'dependency changes / installs'],
    [/(^|[\s;&|(])npx\s/, 'npx may download packages — use `pnpm exec` / `npm run`'],
    [/db:(?:migrate|seed|push|drop)\b|drizzle-kit\s+(?:push|migrate|drop|up)\b/,
      "writes to the user's local database"],
    [/\b(?:curl|wget|ssh|scp)\b/, 'network access'],
    [/\bdocker(?:-compose|\s+compose)?\s+(?:run|rm|rmi|stop|kill|exec|start|restart|up|down|system|volume|network|prune|build|pull|push)\b/,
      'changing Docker state (only `docker info` is needed)'],
    [/\bsudo\b/, 'sudo'],
    [/\brm\s+(?:-\S*[rR]|--recursive)/, 'recursive delete'],
    [/(^|[\s/"'=<>])\.env(?:\.|\b)|secrets\.json|~\/\.devdigest/, 'secrets files'],
  ];
  for (const [re, why] of RULES) {
    if (re.test(cmd)) deny(`blocked command (${why}).`);
  }
  // Shell writes (redirect, tee, sed -i, mv, cp) into protected paths.
  const writes = /(?:>|\btee\b|\bsed\s+-i|\bmv\b|\bcp\b|\btouch\b)/.test(cmd);
  const touchesProtected =
    /\.claude\/|src\/db\/migrations\/|\b(?:AGENTS|CLAUDE)\.md\b|\bpackage(?:-lock)?\.json\b|pnpm-lock\.yaml|\.devdigest\/|docs\/plans\/|tsconfig[\w.-]*\.json|\.config\.[mc]?[jt]s\b|\.dependency-cruiser/.test(cmd);
  if (writes && touchesProtected) deny('shell write into a protected path — use Edit/Write on files the plan names.');
  process.exit(0);
}

process.exit(0);
