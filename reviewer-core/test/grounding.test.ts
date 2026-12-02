import { describe, it, expect } from 'vitest';
import type { Finding, UnifiedDiff } from '@devdigest/shared';
import { groundFindings, MAX_FINDING_SPAN_LINES } from '../src/grounding.js';

/** One file whose only changed (new-side) line is 120. */
const DIFF: UnifiedDiff = {
  raw: '',
  files: [
    {
      path: 'src/app.ts',
      additions: 1,
      deletions: 0,
      hunks: [
        { file: 'src/app.ts', oldStart: 119, oldLines: 2, newStart: 119, newLines: 3, newLineNumbers: [120] },
      ],
    },
  ],
};

function f(partial: Partial<Finding>): Finding {
  return {
    id: 'x',
    severity: 'WARNING',
    category: 'bug',
    title: 't',
    file: 'src/app.ts',
    start_line: 120,
    end_line: 120,
    rationale: 'r',
    confidence: 0.8,
    ...partial,
  };
}

describe('grounding — range precision', () => {
  it('keeps a range that touches the hunk and spans up to the limit', () => {
    const atLimit = f({ start_line: 100, end_line: 100 + MAX_FINDING_SPAN_LINES - 1 });
    expect(groundFindings([atLimit], DIFF).kept).toHaveLength(1);
  });

  it('drops a range wider than the limit even though it touches the hunk', () => {
    const tooWide = f({ start_line: 100, end_line: 100 + MAX_FINDING_SPAN_LINES });
    const res = groundFindings([tooWide], DIFF);
    expect(res.kept).toHaveLength(0);
    expect(res.dropped[0]!.reason).toMatch(/span/);
  });

  it('drops the classic catch-all range 1–5000', () => {
    const res = groundFindings([f({ start_line: 1, end_line: 5000 })], DIFF);
    expect(res.kept).toHaveLength(0);
  });

  it('accepts a reversed range (end before start) by its absolute span', () => {
    expect(groundFindings([f({ start_line: 125, end_line: 118 })], DIFF).kept).toHaveLength(1);
  });

  it('full-file kinds are exempt from the span limit', () => {
    const scanner = f({ start_line: 1, end_line: 5000, kind: 'secret_leak' });
    expect(groundFindings([scanner], DIFF).kept).toHaveLength(1);
  });
});
