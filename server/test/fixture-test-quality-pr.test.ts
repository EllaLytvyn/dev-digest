import { describe, it, expect } from 'vitest';
import { parseUnifiedDiff } from '../src/adapters/git/diff-parser.js';
import {
  DISCOUNT_SOURCE,
  DISCOUNT_TEST_SOURCE,
  FIXTURE_FILES,
  buildFixturePatches,
  buildNewFilePatch,
  fixtureHeadSha,
} from '../scripts/fixture-test-quality-pr.js';

/**
 * The M2 control-experiment fixture (spec §10.3) is only useful if (1) its
 * pr_files patches are real hunks the review can ground findings on, and
 * (2) the test file really covers ONLY the happy path — otherwise run A
 * (no skills) vs run B (uncovered-branches + edge-cases) has nothing to show.
 * No DB here: the patch builder is pure.
 */

/** Independent hunk check: header counts must equal the body's line counts. */
function checkHunks(patch: string): { oldLines: number; newLines: number; bodyLines: number }[] {
  const lines = patch.split('\n');
  const hunks: { oldLines: number; newLines: number; bodyLines: number }[] = [];
  let i = 0;
  while (i < lines.length) {
    const m = lines[i]!.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/);
    if (!m) throw new Error(`expected hunk header at line ${i + 1}: ${lines[i]}`);
    const wantOld = m[2] === undefined ? 1 : Number(m[2]);
    const wantNew = m[4] === undefined ? 1 : Number(m[4]);
    let gotOld = 0;
    let gotNew = 0;
    let body = 0;
    i++;
    while (i < lines.length && !lines[i]!.startsWith('@@')) {
      const l = lines[i]!;
      if (l.startsWith('+')) gotNew++;
      else if (l.startsWith('-')) gotOld++;
      else if (l.startsWith(' ')) {
        gotOld++;
        gotNew++;
      } else throw new Error(`line without +/-/space prefix: ${JSON.stringify(l)}`);
      body++;
      i++;
    }
    expect(gotOld).toBe(wantOld);
    expect(gotNew).toBe(wantNew);
    hunks.push({ oldLines: gotOld, newLines: gotNew, bodyLines: body });
  }
  return hunks;
}

describe('fixture-test-quality-pr patches', () => {
  const rows = buildFixturePatches();

  it('has one pr_files row per fixture file, each with a non-empty patch', () => {
    expect(rows.map((r) => r.path)).toEqual([
      'src/pricing/discount.ts',
      'src/pricing/discount.test.ts',
    ]);
    for (const r of rows) expect(r.patch.length).toBeGreaterThan(0);
  });

  it('every patch is a valid hunk whose header counts match its body', () => {
    for (const r of rows) {
      const hunks = checkHunks(r.patch);
      expect(hunks).toHaveLength(1);
      expect(r.patch.startsWith('@@ -0,0 +1,')).toBe(true); // new file
      expect(r.additions).toBe(hunks[0]!.newLines);
      expect(r.deletions).toBe(0);
    }
  });

  it('a new-file patch reproduces the file content exactly', () => {
    for (const f of FIXTURE_FILES) {
      const patch = buildNewFilePatch(f.content);
      const body = patch.split('\n').slice(1).map((l) => l.slice(1)).join('\n');
      expect(`${body}\n`).toBe(f.content);
    }
  });

  it('has no trailing newline (the parser would count it as an extra context line)', () => {
    for (const r of rows) expect(r.patch.endsWith('\n')).toBe(false);
  });

  it('parses like diffFromPrFiles assembles it, and the branch lines are groundable', () => {
    const raw = rows
      .flatMap((r) => [`diff --git a/${r.path} b/${r.path}`, `--- a/${r.path}`, `+++ b/${r.path}`, r.patch])
      .join('\n');
    const diff = parseUnifiedDiff(raw);
    expect(diff.files.map((f) => f.path)).toEqual(rows.map((r) => r.path));
    for (const [i, f] of diff.files.entries()) {
      expect(f.additions).toBe(rows[i]!.additions);
      expect(f.hunks[0]!.newLineNumbers).toHaveLength(rows[i]!.additions);
    }
    const src = diff.files[0]!;
    const srcLines = DISCOUNT_SOURCE.split('\n');
    const throwLine = srcLines.findIndex((l) => l.includes('if (pct > 100)')) + 1;
    const zeroLine = srcLines.findIndex((l) => l.includes('if (pct === 0)')) + 1;
    expect(throwLine).toBeGreaterThan(0);
    expect(zeroLine).toBeGreaterThan(0);
    expect(src.hunks[0]!.newLineNumbers).toContain(throwLine);
    expect(src.hunks[0]!.newLineNumbers).toContain(zeroLine);
  });

  it('head SHA is deterministic', () => {
    expect(fixtureHeadSha(rows)).toBe(fixtureHeadSha(buildFixturePatches()));
    expect(fixtureHeadSha(rows)).toMatch(/^[0-9a-f]{40}$/);
  });
});

describe('fixture test file covers only the happy path', () => {
  it('has exactly one test case', () => {
    expect(DISCOUNT_TEST_SOURCE.match(/\bit\(/g)).toHaveLength(1);
    expect(DISCOUNT_TEST_SOURCE).not.toMatch(/\btest\(/);
  });

  it('never exercises the throw branch, 0, 100, negative or invalid pct', () => {
    expect(DISCOUNT_TEST_SOURCE).not.toMatch(/toThrow/);
    const calls = [...DISCOUNT_TEST_SOURCE.matchAll(/applyDiscount\(([^,]+),\s*([^)]+)\)/g)];
    expect(calls.length).toBeGreaterThan(0);
    for (const [, , pctArg] of calls) {
      const pct = Number(pctArg);
      expect(Number.isFinite(pct)).toBe(true);
      expect(pct).toBeGreaterThan(0);
      expect(pct).toBeLessThan(100);
    }
  });

  it('the source under test really has the branches the test misses', () => {
    expect(DISCOUNT_SOURCE).toMatch(/if \(pct > 100\) \{\s*throw/);
    expect(DISCOUNT_SOURCE).toMatch(/if \(pct === 0\) \{\s*return price;/);
    expect(DISCOUNT_SOURCE).not.toMatch(/pct < 0/); // negative pct is unguarded
  });
});
