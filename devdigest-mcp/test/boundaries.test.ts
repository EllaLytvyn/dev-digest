import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/** Files keyed by package-relative path, e.g. `src/http/client.ts`. */
type Files = Record<string, string>;

const CLIENT = 'src/http/client.ts';
const VALUE_SHARED_ALLOWED = new Set([CLIENT, 'src/run-result.ts']);

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1');
}

function importsOf(source: string): string[] {
  const specs: string[] = [];
  const re = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)['"]([^'"]+)['"]/g;
  for (const m of source.matchAll(re)) specs.push(m[1] as string);
  return specs;
}

/** Package-relative module id of a relative import, without extension. */
function resolveRelative(file: string, spec: string): string {
  return path.posix.normalize(path.posix.join(path.posix.dirname(file), spec)).replace(/\.(js|ts)$/, '');
}

export function checkBoundaries(files: Files): string[] {
  const problems: string[] = [];
  for (const [file, raw] of Object.entries(files)) {
    const code = stripComments(raw);

    for (const spec of importsOf(code)) {
      if (spec.startsWith('.')) {
        if (resolveRelative(file, spec).startsWith('..')) problems.push(`${file}: imports outside src (${spec})`);
        else if (resolveRelative(file, spec) === CLIENT.replace(/\.ts$/, '') && file !== 'src/index.ts') {
          problems.push(`${file}: only index.ts may import http/client`);
        }
      } else if (spec.startsWith('@devdigest/') && spec !== '@devdigest/shared') {
        problems.push(`${file}: only @devdigest/shared may be imported from other packages (${spec})`);
      }
    }

    // Shared schemas are Zod 3: only these two files may use them as values.
    if (!VALUE_SHARED_ALLOWED.has(file) && /\b(?:import|export)\s+(?!type\b)[^;]*?from\s*['"]@devdigest\/shared['"]/.test(code)) {
      problems.push(`${file}: value import from @devdigest/shared is allowed only in ${[...VALUE_SHARED_ALLOWED].join(' and ')}`);
    }

    if (file !== CLIENT && /(?<![\w$.])fetch\s*\(|globalThis\.fetch/.test(code)) {
      problems.push(`${file}: fetch is allowed only in ${CLIENT}`);
    }

    if (file === 'src/format.ts') {
      for (const spec of importsOf(code)) {
        if (/(^|\/)http\//.test(spec) || spec.startsWith('@modelcontextprotocol/')) {
          problems.push(`${file}: format.ts must stay pure (${spec})`);
        }
      }
    }

    if (/console\.(log|info|debug)\b|process\.stdout/.test(code)) {
      problems.push(`${file}: stdout carries the protocol (console.log / process.stdout)`);
    }

    if (file !== 'src/log.ts' && /console\.error\b/.test(code)) {
      problems.push(`${file}: console.error is allowed only in src/log.ts`);
    }
  }
  return problems;
}

function readSrc(): Files {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const files: Files = {};
  for (const entry of readdirSync(path.join(root, 'src'), { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith('.ts')) continue;
    const abs = path.join(entry.parentPath, entry.name);
    files[path.relative(root, abs).split(path.sep).join('/')] = readFileSync(abs, 'utf8');
  }
  return files;
}

describe('import and output boundaries', () => {
  it('src respects every rule', () => {
    const files = readSrc();
    expect(Object.keys(files)).toContain(CLIENT);
    expect(checkBoundaries(files)).toEqual([]);
  });

  // Each rule must fire on a violating line, otherwise a wrong regex passes silently.
  it.each([
    ['import from another package', { 'src/tools/x.ts': `import { a } from '../../../server/src/db/index.js';` }, /outside src/],
    ['dynamic import of another package', { 'src/x.ts': `const m = await import('../../reviewer-core/src/index.js');` }, /outside src/],
    ['deep shared import', { 'src/x.ts': `import { a } from '@devdigest/shared/contracts';` }, /only @devdigest\/shared/],
    ['other @devdigest package', { 'src/x.ts': `import { a } from '@devdigest/reviewer-core';` }, /only @devdigest\/shared/],
    ['value import from shared in a tool', { 'src/tools/x.ts': `import { Severity } from '@devdigest/shared';` }, /value import from @devdigest\/shared/],
    ['mixed value and type import from shared', { 'src/x.ts': `import { Severity, type Repo } from '@devdigest/shared';` }, /value import from @devdigest\/shared/],
    ['fetch outside the client', { 'src/tools/x.ts': `const r = await fetch('http://x');` }, /fetch is allowed only/],
    ['globalThis.fetch outside the client', { 'src/x.ts': `const f = globalThis.fetch;` }, /fetch is allowed only/],
    ['client imported by a tool', { 'src/tools/x.ts': `import { createApiClient } from '../http/client.js';` }, /only index\.ts/],
    ['format.ts importing http', { 'src/format.ts': `import { x } from './http/resolve.js';` }, /format\.ts must stay pure/],
    ['format.ts importing the SDK', { 'src/format.ts': `import { McpServer } from '@modelcontextprotocol/server';` }, /format\.ts must stay pure/],
    ['console.log', { 'src/x.ts': `console.log('hi');` }, /stdout/],
    ['console.info', { 'src/x.ts': `console.info('hi');` }, /stdout/],
    ['process.stdout', { 'src/x.ts': `process.stdout.write('hi');` }, /stdout/],
    ['console.error outside log.ts', { 'src/x.ts': `console.error('hi');` }, /only in src\/log\.ts/],
  ] as Array<[string, Files, RegExp]>)('flags: %s', (_name, files, expected) => {
    const problems = checkBoundaries(files);
    expect(problems.length).toBeGreaterThan(0);
    expect(problems.join('\n')).toMatch(expected);
  });

  it.each([
    ['index.ts importing the client', { 'src/index.ts': `import { createApiClient } from './http/client.js';` }],
    ['a type-only shared import', { 'src/x.ts': `import type { Repo } from '@devdigest/shared';` }],
    ['a value import from shared in run-result.ts', { 'src/run-result.ts': `import { Severity, type RunSummary } from '@devdigest/shared';` }],
    ['a value import from shared in the client', { 'src/http/client.ts': `import { Repo } from '@devdigest/shared';` }],
    ['a multi-line type import from shared', { 'src/tools/x.ts': `import type {\n  Repo,\n  Agent,\n} from '@devdigest/shared';` }],
    ['console.error inside log.ts', { 'src/log.ts': `console.error('hi');` }],
    ['fetch inside the client', { 'src/http/client.ts': `await fetchImpl(url); const f = fetch(url);` }],
    ['fetch mentioned in a comment', { 'src/x.ts': `// never call fetch('x') here\n/* fetch( */` }],
    ['a method named like fetch', { 'src/x.ts': `await api.fetch(1);` }],
  ] as Array<[string, Files]>)('allows: %s', (_name, files) => {
    expect(checkBoundaries(files)).toEqual([]);
  });
});
