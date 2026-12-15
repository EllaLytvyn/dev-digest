import type { SmartDiffRole } from '@devdigest/shared';

/** Display order of the role groups. */
export const SMART_DIFF_ROLE_ORDER: readonly SmartDiffRole[] = [
  'core',
  'tests',
  'wiring',
  'docs',
  'boilerplate',
];

/**
 * First-match-wins, in this order: boilerplate -> tests -> wiring -> docs. `core` is the fallback.
 * Pattern without `/` = basename at any depth; pattern with `/` = full path (`**` + `/` = zero or more segments).
 */
export const CLASSIFY_RULES: readonly { role: SmartDiffRole; patterns: readonly string[] }[] = [
  {
    role: 'boilerplate',
    patterns: [
      '*.lock',
      'package-lock.json',
      'pnpm-lock.yaml',
      '**/dist/**',
      '**/build/**',
      '*.generated.*',
      '*.min.js',
      '*.min.css',
      '*.snap',
      '**/__snapshots__/**',
    ],
  },
  {
    role: 'tests',
    patterns: [
      '**/*.test.ts',
      '**/*.test.tsx',
      '**/*.spec.ts',
      '**/*.spec.tsx',
      '**/__tests__/**',
      'test/**',
      'tests/**',
      '**/test/**',
      '**/tests/**',
      'e2e/**',
    ],
  },
  {
    role: 'wiring',
    patterns: [
      'index.ts',
      'index.js',
      '*.config.*',
      'tsconfig*.json',
      '.eslintrc*',
      '.env*',
      'docker-compose*',
      'Dockerfile*',
      '.github/**',
      '.claude/**',
    ],
  },
  {
    role: 'docs',
    patterns: ['*.md', 'README*', 'CHANGELOG*', 'LICENSE*', 'docs/**'],
  },
];
