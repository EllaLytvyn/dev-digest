/** Conventions Extractor — pure parts: config search, evidence check, dedupe, skill body. */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp, mkdir, writeFile, symlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { findCheckoutFiles } from '../src/platform/checkout-files.js';
import {
  buildSkillDraft,
  cleanConfidence,
  clip,
  isConfigFile,
  isSameRule,
  locateSnippet,
  selectNew,
  verifyCandidates,
  type VerifiedCandidate,
} from '../src/modules/conventions/helpers.js';
import type { ConventionRow } from '../src/db/rows.js';

const FILE = `import { toast } from './toast';

export const load = async () => {
  try {
    return await api.get('/blogs');
  } catch (error) {
    toast.error(error.message || MESSAGES.FETCH);

    return null;
  }
};
`;

const row = (over: Partial<ConventionRow> = {}): ConventionRow => ({
  id: 'id-1',
  workspaceId: 'w',
  repoId: 'r',
  rule: 'Errors are shown with toast',
  category: 'error handling',
  evidencePath: 'src/load.js',
  evidenceSnippet: 'toast.error(error.message || MESSAGES.FETCH);',
  evidenceStartLine: 7,
  evidenceEndLine: 7,
  evidenceSha: 'abc',
  confidence: 0.6,
  accepted: true,
  rejected: false,
  createdAt: new Date(0),
  ...over,
});

describe('locateSnippet', () => {
  it('finds a multi-line snippet whatever the indentation or blank lines, and returns the real code', () => {
    const found = locateSnippet(FILE, "catch (error) {\ntoast.error(error.message || MESSAGES.FETCH);\nreturn null;");
    expect(found).toEqual({
      startLine: 6,
      endLine: 9,
      snippet:
        "} catch (error) {\n  toast.error(error.message || MESSAGES.FETCH);\n\n  return null;",
    });
  });

  it('finds part of a single line', () => {
    expect(locateSnippet(FILE, "api.get('/blogs')")).toMatchObject({ startLine: 5, endLine: 5 });
  });

  it('rejects invented, reordered, shortened and trivial snippets', () => {
    expect(locateSnippet(FILE, 'toast.success("Saved");')).toBeNull();
    expect(locateSnippet(FILE, 'return null;\ntoast.error(error.message || MESSAGES.FETCH);')).toBeNull();
    expect(locateSnippet(FILE, 'try {\n...\nreturn null;')).toBeNull();
    expect(locateSnippet(FILE, '};')).toBeNull();
    expect(locateSnippet(FILE, '   \n ')).toBeNull();
  });

  it('cuts long evidence to its first lines', () => {
    const long = Array.from({ length: 40 }, (_, i) => `const value${i} = ${i};`).join('\n');
    expect(locateSnippet(long, long)).toMatchObject({ startLine: 1, endLine: 12 });
  });
});

describe('verifyCandidates', () => {
  const files = new Map([['src/load.js', FILE]]);
  const good = {
    category: 'Error-Handling!',
    rule: '  - Errors are\n shown with toast ',
    evidence_path: './src/load.js',
    evidence_snippet: 'toast.error(error.message || MESSAGES.FETCH);',
    confidence: 85,
  };

  it('keeps a candidate with real evidence and cleans its fields', () => {
    const { verified, dropped } = verifyCandidates([good], files);
    expect(dropped).toBe(0);
    expect(verified[0]).toMatchObject({
      category: 'error handling',
      rule: 'Errors are shown with toast',
      confidence: 0.85,
      evidence: { path: 'src/load.js', startLine: 7, endLine: 7 },
    });
  });

  it('drops a file that was not sampled, a snippet that is not there and an empty rule', () => {
    const { verified, dropped } = verifyCandidates(
      [
        { ...good, evidence_path: '../.env' },
        { ...good, evidence_path: 'src/ghost.js' },
        { ...good, evidence_snippet: 'throw new HttpError(500)' },
        { ...good, rule: '  ' },
      ],
      files,
    );
    expect(verified).toEqual([]);
    expect(dropped).toBe(4);
  });

  it('forgives what models add to a path, but not an unknown file', () => {
    for (const path of ['file:src/load.js', 'file://src/load.js', '/src/load.js', '`src/load.js`', 'src/load.js:7', 'src/load.js:6-9']) {
      expect(verifyCandidates([{ ...good, evidence_path: path }], files).verified[0]?.evidence.path, path).toBe('src/load.js');
    }
    expect(verifyCandidates([{ ...good, evidence_path: 'file:../src/load.js' }], files).dropped).toBe(1);
  });

  it('clamps confidence', () => {
    expect([cleanConfidence(0.5), cleanConfidence(70), cleanConfidence(-1), cleanConfidence(1000), cleanConfidence(NaN)]).toEqual([
      0.5, 0.7, 0, 1, 0,
    ]);
  });
});

describe('selectNew', () => {
  const cand = (over: Partial<VerifiedCandidate> = {}): VerifiedCandidate => ({
    rule: 'Use camelCase file names for hooks',
    category: 'naming',
    confidence: 0.5,
    evidence: { path: 'src/useX.js', snippet: 'export const useX = () => {', startLine: 1, endLine: 1 },
    ...over,
  });

  it('skips what is already decided: same rule in other words, same code, overlapping lines', () => {
    expect(selectNew([cand({ rule: 'Errors are shown with toast always' })], [row()])).toEqual([]);
    const sameCode = {
      path: 'src/load.js',
      snippet: 'toast.error(error.message  || MESSAGES.FETCH);',
      startLine: 90,
      endLine: 90,
    };
    expect(selectNew([cand({ evidence: sameCode })], [row()])).toEqual([]);
    const overlap = { path: 'src/load.js', snippet: 'something else here', startLine: 5, endLine: 8 };
    expect(selectNew([cand({ evidence: overlap })], [row()])).toEqual([]);
    expect(selectNew([cand()], [row()])).toHaveLength(1);
  });

  it('drops repeats inside one answer and keeps the most confident one, best first', () => {
    const out = selectNew(
      [cand({ confidence: 0.3 }), cand({ confidence: 0.9 }), cand({ rule: 'Wrap storage access', confidence: 0.95 })],
      [],
    );
    expect(out.map((c) => c.confidence)).toEqual([0.95, 0.9]);
  });

  it('isSameRule does not merge different rules', () => {
    expect(isSameRule('Errors are shown with toast', 'HTTP goes through the shared axios instance')).toBe(false);
  });
});

describe('config files', () => {
  let root: string;
  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'dd-conf-'));
    for (const dir of ['client', 'node_modules/x', '.hidden', 'a/b/c/d']) await mkdir(join(root, dir), { recursive: true });
    for (const f of ['tsconfig.json', 'client/eslint.config.js', 'client/.env', 'node_modules/x/.eslintrc', '.hidden/tsconfig.json', 'a/b/c/d/tsconfig.json']) {
      await writeFile(join(root, f), '{}');
    }
    await symlink(join(root, 'tsconfig.json'), join(root, 'client', 'tsconfig.json'));
  });
  afterAll(() => rm(root, { recursive: true, force: true }));

  it('finds nested configs, never .env, symlinks, dot-folders, excluded or too deep folders', async () => {
    const found = await findCheckoutFiles(root, isConfigFile, { maxDepth: 3, limit: 8, excludedDirs: ['node_modules'] });
    expect(found).toEqual(['tsconfig.json', 'client/eslint.config.js']);
    expect(await findCheckoutFiles(join(root, 'nope'), isConfigFile, { maxDepth: 1, limit: 8, excludedDirs: [] })).toEqual([]);
  });

  it('knows config names', () => {
    for (const yes of ['.prettierrc', '.eslintrc.cjs', 'tsconfig.base.json', 'biome.json']) expect(isConfigFile(yes)).toBe(true);
    for (const no of ['.env', 'package.json', 'eslint.config.js.bak', 'my-tsconfig.json']) expect(isConfigFile(no)).toBe(false);
  });

  it('clip cuts at a line end', () => {
    expect(clip('aaa\nbbb\nccc', 6)).toBe('aaa\n… (truncated)');
    expect(clip('aaa', 6)).toBe('aaa');
  });
});

describe('buildSkillDraft', () => {
  it('merges rules of one category under one heading and cites the evidence', () => {
    const draft = buildSkillDraft(
      [
        row(),
        row({ id: 'id-2', rule: 'HTTP goes through axios', category: 'api layer', evidencePath: 'src/api.js', evidenceStartLine: 1, evidenceEndLine: 3 }),
        row({ id: 'id-3', rule: 'Never throw from a hook' }),
      ],
      'burnjohn/quick-blog',
    );
    expect(draft.name).toBe('repo-conventions');
    expect(draft.description).toBe('3 house conventions extracted from burnjohn/quick-blog');
    expect(draft.body.match(/^## /gm)).toHaveLength(2);
    expect(draft.body).toContain('Detected in `src/load.js:7`.');
    expect(draft.body).toContain('Detected in `src/api.js:1-3`.');
    expect(draft.evidence_files).toEqual(['src/load.js', 'src/api.js']);
    expect(buildSkillDraft([row()], 'a/b').description).toBe('1 house convention extracted from a/b');
  });
});
