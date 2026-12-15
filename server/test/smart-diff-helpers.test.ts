import { describe, it, expect } from 'vitest';
import { buildSmartDiff, latestReviewFindings } from '../src/modules/smart-diff/helpers.js';

describe('buildSmartDiff', () => {
  const files = [
    { path: 'pnpm-lock.yaml', additions: 10, deletions: 2 },
    { path: 'src/a.ts', additions: 5, deletions: 1 },
    { path: 'src/a.test.ts', additions: 3, deletions: 0 },
    { path: 'src/b.ts', additions: 4, deletions: 4 },
  ];

  it('returns the five groups in fixed order, empty ones included, files in input order', () => {
    const d = buildSmartDiff(files, []);
    expect(d.groups.map((g) => g.role)).toEqual(['core', 'tests', 'wiring', 'docs', 'boilerplate']);
    expect(d.groups[0]!.files.map((f) => f.path)).toEqual(['src/a.ts', 'src/b.ts']);
    expect(d.groups[1]!.files.map((f) => f.path)).toEqual(['src/a.test.ts']);
    expect(d.groups[2]!.files).toEqual([]);
    expect(d.groups[3]!.files).toEqual([]);
    expect(d.groups[4]!.files.map((f) => f.path)).toEqual(['pnpm-lock.yaml']);
    expect(d.split_suggestion).toEqual({ too_big: false, total_lines: 29, proposed_splits: [] });
  });

  it('dedups and sorts finding_lines and ignores findings for files outside the PR', () => {
    const d = buildSmartDiff(files, [
      { file: 'src/a.ts', startLine: 30 },
      { file: 'src/a.ts', startLine: 4 },
      { file: 'src/a.ts', startLine: 30 },
      { file: 'src/other.ts', startLine: 1 },
    ]);
    const a = d.groups[0]!.files.find((f) => f.path === 'src/a.ts')!;
    expect(a.finding_lines).toEqual([4, 30]);
    const all = d.groups.flatMap((g) => g.files);
    expect(all.some((f) => f.path === 'src/other.ts')).toBe(false);
    expect(all.find((f) => f.path === 'src/b.ts')!.finding_lines).toEqual([]);
  });
});

describe('latestReviewFindings', () => {
  const r = (agentId: string | null, file: string, startLine: number) => ({
    review: { agentId },
    findings: [{ file, startLine }],
  });

  it('takes only the newest review per agent (null agent = one group)', () => {
    // newest first
    const out = latestReviewFindings([
      r('A', 'a.ts', 1),
      r(null, 'n.ts', 5),
      r('B', 'b.ts', 2),
      r('A', 'a.ts', 99),
      r(null, 'n.ts', 98),
    ]);
    expect(out).toEqual([
      { file: 'a.ts', startLine: 1 },
      { file: 'n.ts', startLine: 5 },
      { file: 'b.ts', startLine: 2 },
    ]);
  });
});
