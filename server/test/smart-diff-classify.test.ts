import { describe, expect, it } from 'vitest';
import type { SmartDiffRole } from '@devdigest/shared';
import { classifyFile } from '../src/modules/smart-diff/classify.js';
import { SMART_DIFF_ROLE_ORDER } from '../src/modules/smart-diff/constants.js';

const table: [string, SmartDiffRole][] = [
  // boilerplate
  ['pnpm-lock.yaml', 'boilerplate'],
  ['package-lock.json', 'boilerplate'],
  ['yarn.lock', 'boilerplate'],
  ['Cargo.lock', 'boilerplate'],
  ['dist/index.js', 'boilerplate'], // boilerplate is checked before wiring `index.js`
  ['build/out.js', 'boilerplate'],
  ['client/dist/x.js', 'boilerplate'], // dist/** matches at any depth
  ['packages/a/build/b.js', 'boilerplate'],
  ['src/x.generated.ts', 'boilerplate'],
  ['vendor/jquery.min.js', 'boilerplate'],
  ['src/__tests__/__snapshots__/x.snap', 'boilerplate'],
  // tests
  ['src/a.test.ts', 'tests'],
  ['src/a.test.tsx', 'tests'],
  ['test/reviews.it.test.ts', 'tests'],
  ['src/a.spec.ts', 'tests'],
  ['server/test/helpers/pg.ts', 'tests'],
  ['tests/x.ts', 'tests'],
  ['src/__tests__/a.ts', 'tests'],
  ['e2e/specs/05-pr-diff.flow.json', 'tests'],
  // starting decision: tests are checked before docs, e2e/** wins
  ['e2e/README.md', 'tests'],
  // wiring
  ['src/index.ts', 'wiring'],
  ['lib/index.js', 'wiring'],
  ['vite.config.ts', 'wiring'],
  ['tsconfig.json', 'wiring'],
  ['tsconfig.build.json', 'wiring'],
  ['.eslintrc.cjs', 'wiring'],
  ['.env.example', 'wiring'],
  ['docker-compose.dev.yml', 'wiring'],
  ['.github/workflows/ci.yml', 'wiring'],
  // wiring is checked before docs
  ['.claude/skills/security/SKILL.md', 'wiring'],
  // docs
  ['README.md', 'docs'],
  ['server/README.md', 'docs'],
  ['docs/plans/x.md', 'docs'],
  ['CHANGELOG.md', 'docs'],
  ['LICENSE', 'docs'],
  // core (fallback)
  ['src/config.ts', 'core'], // `*.config.*` needs a prefix before `.config.`
  ['src/modules/reviews/service.ts', 'core'],
  ['package.json', 'core'],
  // normalization
  ['src\\a.test.ts', 'tests'],
  ['./src/a.test.ts', 'tests'],
];

describe('classifyFile', () => {
  it.each(table)('%s -> %s', (path, role) => {
    expect(classifyFile(path)).toBe(role);
  });

  it('SMART_DIFF_ROLE_ORDER is the display order', () => {
    expect([...SMART_DIFF_ROLE_ORDER]).toEqual(['core', 'tests', 'wiring', 'docs', 'boilerplate']);
  });
});
