#!/usr/bin/env node
// PreToolUse hook for the `planner` subagent (wired in .claude/agents/planner.md, matcher Write).
// The planner may create exactly one kind of file: its plan, `docs/plans/<slug>.md`. Every other
// Write is denied. Exit 0 = allow; exit 2 = deny (stderr is shown to the agent). Fail-closed.
import { readFileSync } from 'node:fs';
import path from 'node:path';

function deny(reason) {
  process.stderr.write(
    `⛔ planner-guard: ${reason}\n   The planner writes only its plan: docs/plans/<slug>.md.\n`,
  );
  process.exit(2);
}

let input;
try {
  input = JSON.parse(readFileSync(0, 'utf8'));
} catch {
  deny('could not parse the hook input.');
}

if (input.tool_name !== 'Write') process.exit(0);

const root = path.resolve(process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd());
const file = input.tool_input?.file_path;
if (typeof file !== 'string' || !file) deny('missing file_path.');

const rel = path.relative(root, path.resolve(root, file)).split(path.sep).join('/');
if (!/^docs\/plans\/[a-z0-9][a-z0-9-]*\.md$/.test(rel)) {
  deny(`Write on \`${rel}\` is not allowed.`);
}
process.exit(0);
