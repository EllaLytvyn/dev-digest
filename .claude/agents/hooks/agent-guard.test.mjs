// Tests for agent-guard.mjs — run: node --test .claude/agents/hooks/agent-guard.test.mjs
// Each case feeds the hook JSON on stdin, exactly as Claude Code does, and checks the exit code
// (0 = allow, 2 = deny). No dependencies.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const GUARD = fileURLToPath(new URL('./agent-guard.mjs', import.meta.url));
const ROOT = path.resolve(path.dirname(GUARD), '../../..');

function run(policy, payload, raw) {
  const args = policy === undefined ? [GUARD] : [GUARD, policy];
  const r = spawnSync(process.execPath, args, {
    input: raw ?? JSON.stringify(payload),
    env: { ...process.env, CLAUDE_PROJECT_DIR: ROOT },
    encoding: 'utf8',
  });
  return r;
}
const file = (tool, p) => ({ tool_name: tool, tool_input: { file_path: path.isAbsolute(p) ? p : path.join(ROOT, p) } });
const bash = (command) => ({ tool_name: 'Bash', tool_input: { command } });

function cases(policy, list) {
  for (const [label, payload, expected] of list) {
    test(`${policy}: ${label} → ${expected}`, () => {
      const r = run(policy, payload);
      assert.equal(r.status, expected, r.stderr);
      if (expected === 2) assert.match(r.stderr, new RegExp(`^⛔ agent-guard\\[${policy}\\]`));
    });
  }
}

test('unparsable stdin → 2', () => assert.equal(run('test-writer', null, 'not json').status, 2));
test('unknown policy → 2', () => assert.equal(run('nope', bash('pnpm test')).status, 2));
test('missing policy → 2', () => assert.equal(run(undefined, bash('pnpm test')).status, 2));

for (const policy of ['test-writer', 'architecture-reviewer', 'plan-verifier', 'doc-writer']) {
  cases(policy, [
    ['Read server/.env', file('Read', 'server/.env'), 2],
    ['Read client/.env.local', file('Read', 'client/.env.local'), 2],
    ['Read server/.env.example', file('Read', 'server/.env.example'), 0],
    ['Read server/src/app.ts', file('Read', 'server/src/app.ts'), 0],
    ['Read secrets.json', file('Read', 'secrets.json'), 2],
    ['Write .claude/agents/x.md', file('Write', '.claude/agents/x.md'), 2],
    ['Write ../outside.md', file('Write', '../outside.md'), 2],
  ]);
}

cases('test-writer', [
  ['Write client/src/app/x/Foo.test.tsx', file('Write', 'client/src/app/x/Foo.test.tsx'), 0],
  ['Write client/src/lib/findings.test.ts', file('Write', 'client/src/lib/findings.test.ts'), 0],
  ['Write server/test/foo.it.test.ts', file('Write', 'server/test/foo.it.test.ts'), 0],
  ['Edit reviewer-core/test/grounding.test.ts', file('Edit', 'reviewer-core/test/grounding.test.ts'), 0],
  ['Edit server/INSIGHTS.md', file('Edit', 'server/INSIGHTS.md'), 0],
  ['Edit repo-intel INSIGHTS.md', file('Edit', 'server/src/modules/repo-intel/INSIGHTS.md'), 0],
  ['Write server/src/app.ts', file('Write', 'server/src/app.ts'), 2],
  ['Edit server/src/adapters/mocks.ts', file('Edit', 'server/src/adapters/mocks.ts'), 2],
  ['Edit client/src/test/setup.ts', file('Edit', 'client/src/test/setup.ts'), 2],
  ['Edit client/src/components/Foo.tsx', file('Edit', 'client/src/components/Foo.tsx'), 2],
  ['Write ../outside.test.ts', file('Write', '../outside.test.ts'), 2],
  ['Edit server/vitest.config.ts', file('Edit', 'server/vitest.config.ts'), 2],
  ['Bash cd server && vitest one file', bash(`cd "${ROOT}/server" && pnpm exec vitest run test/x.test.ts`), 0],
  ['Bash relative cd', bash('cd server && pnpm exec vitest run --exclude "**/*.it.test.ts"'), 0],
  ['Bash pnpm test', bash('pnpm test'), 0],
  ['Bash npm test', bash('npm test'), 0],
  ['Bash pnpm typecheck', bash('pnpm typecheck'), 0],
  ['Bash docker info', bash('docker info'), 0],
  ['Bash git diff --stat', bash('git diff --stat'), 0],
  ['Bash vitest -u', bash('pnpm exec vitest run -u'), 2],
  ['Bash pnpm test -- --update', bash('pnpm test -- --update'), 2],
  ['Bash vitest --watch', bash('pnpm exec vitest run --watch'), 2],
  ['Bash vitest without run', bash('pnpm exec vitest'), 2],
  ['Bash git commit', bash('git commit -m x'), 2],
  ['Bash chained rm', bash('pnpm test; rm -rf x'), 2],
  ['Bash pipe to tee', bash('pnpm test | tee x'), 2],
  ['Bash redirect', bash('pnpm test > out.txt'), 2],
  ['Bash cd outside', bash('cd /tmp && pnpm test'), 2],
  ['Bash two && commands', bash('cd server && pnpm test && pnpm typecheck'), 2],
  ['Bash substitution', bash('echo $(curl x)'), 2],
  ['Bash npx', bash('npx vitest'), 2],
  ['Bash pnpm add', bash('pnpm add x'), 2],
  ['Bash pnpm lint (not in group)', bash('pnpm lint'), 2],
]);

cases('architecture-reviewer', [
  ['depcruise --ignore-known', bash('cd server && pnpm exec depcruise src ../reviewer-core/src --config .dependency-cruiser.cjs --ignore-known'), 0],
  ['depcruise --affected + json', bash('pnpm exec depcruise src ../reviewer-core/src --config .dependency-cruiser.cjs --ignore-known --affected origin/main --output-type json'), 0],
  ['pnpm lint', bash('cd client && pnpm lint'), 0],
  ['git show base config', bash('git show origin/main:server/.dependency-cruiser.cjs'), 0],
  ['git merge-base', bash('git merge-base origin/main HEAD'), 0],
  ['depcruise-baseline', bash('pnpm exec depcruise-baseline src ../reviewer-core/src --config .dependency-cruiser.cjs'), 2],
  ['depcruise --output-to', bash('pnpm exec depcruise src ../reviewer-core/src --config .dependency-cruiser.cjs --output-to x'), 2],
  ['depcruise --init', bash('pnpm exec depcruise --init'), 2],
  ['pnpm lint --fix', bash('pnpm lint --fix'), 2],
  ['git diff --output', bash('git diff --output=x.patch'), 2],
  ['pnpm test (not in group)', bash('pnpm test'), 2],
  ['Write docs/x.md', file('Write', 'docs/x.md'), 2],
  ['Edit server/src/app.ts', file('Edit', 'server/src/app.ts'), 2],
]);

cases('plan-verifier', [
  ['vitest unit lane', bash("cd server && pnpm exec vitest run --exclude '**/*.it.test.ts'"), 0],
  ['npm run typecheck', bash('cd reviewer-core && npm run typecheck'), 0],
  ['git diff --name-only', bash('git diff --name-only abc123'), 0],
  ['git status --short', bash('git status --short'), 0],
  ['docker info', bash('docker info'), 0],
  ['depcruise', bash('pnpm exec depcruise src ../reviewer-core/src --config .dependency-cruiser.cjs --ignore-known'), 0],
  ['git checkout', bash('git checkout x'), 2],
  ['vitest -u', bash('pnpm exec vitest run -u'), 2],
  ['Write docs/plans/x.md', file('Write', 'docs/plans/x.md'), 2],
  ['Edit server/test/x.test.ts', file('Edit', 'server/test/x.test.ts'), 2],
]);

cases('doc-writer', [
  ['Write server/docs/run-lifecycle.md', file('Write', 'server/docs/run-lifecycle.md'), 0],
  ['Write docs/adr/0001-x.md', file('Write', 'docs/adr/0001-x.md'), 0],
  ['Write docs/labs/m3/README.md', file('Write', 'docs/labs/m3/README.md'), 0],
  ['Edit client/AGENTS.md', file('Edit', 'client/AGENTS.md'), 0],
  ['Edit README.md', file('Edit', 'README.md'), 0],
  ['Edit server/README.md', file('Edit', 'server/README.md'), 0],
  ['Edit repo-intel README.md', file('Edit', 'server/src/modules/repo-intel/README.md'), 0],
  ['Write client/AGENTS.md', file('Write', 'client/AGENTS.md'), 2],
  ['Edit root AGENTS.md', file('Edit', 'AGENTS.md'), 2],
  ['Write docs/plans/x.md', file('Write', 'docs/plans/x.md'), 2],
  ['Write docs/agent-prompts/x.md', file('Write', 'docs/agent-prompts/x.md'), 2],
  ['Edit docs/improvement-plan.md', file('Edit', 'docs/improvement-plan.md'), 2],
  ['Edit server/INSIGHTS.md', file('Edit', 'server/INSIGHTS.md'), 0],
  ['Edit repo-intel INSIGHTS.md', file('Edit', 'server/src/modules/repo-intel/INSIGHTS.md'), 0],
  ['Write server/specs/x.md', file('Write', 'server/specs/x.md'), 2],
  ['Write server/src/x.ts', file('Write', 'server/src/x.ts'), 2],
  ['Write docs/x.json (not Markdown)', file('Write', 'docs/x.json'), 2],
  ['Write server/docs/diagram.png (not Markdown)', file('Write', 'server/docs/diagram.png'), 2],
  ['Bash git log', bash('git log --oneline -5 -- server/src/modules/reviews'), 0],
  ['Bash git blame', bash('git blame server/src/app.ts'), 0],
  ['Bash pnpm test (not in group)', bash('pnpm test'), 2],
  ['Bash git commit', bash('git commit -m x'), 2],
]);
