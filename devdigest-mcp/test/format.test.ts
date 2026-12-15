import { describe, expect, it } from 'vitest';
import { clip, compactAgent, compactConvention, compactFinding, sortFindings, toolError, toolOk } from '../src/format.js';
import { agent, convention, finding } from './helpers/fake-api.js';

describe('clip', () => {
  it('keeps short text and ends a cut one with an ellipsis within the limit', () => {
    expect(clip('abc', 3)).toBe('abc');
    const cut = clip('x'.repeat(50), 10);
    expect(cut).toHaveLength(10);
    expect(cut.endsWith('…')).toBe(true);
  });
});

describe('compactFinding', () => {
  const f = finding({ rationale: 'r'.repeat(500), suggestion: 's'.repeat(5000), id: 'f-9' });

  it('concise: no id, confidence or end_line; rationale and suggestion clipped to 350', () => {
    const c = compactFinding(f);
    expect(Object.keys(c).sort()).toEqual(['category', 'file', 'line', 'rationale', 'severity', 'suggestion', 'title']);
    expect(c.suggestion).toHaveLength(350);
    expect(compactFinding(finding())).not.toHaveProperty('suggestion');
    expect(c.rationale).toHaveLength(350);
    expect(c.line).toBe(3);
  });

  it('detailed: adds id, confidence, end_line; texts clipped to 4000', () => {
    const c = compactFinding(f, 'detailed');
    expect(c).toMatchObject({ id: 'f-9', category: 'bug', confidence: 0.8, end_line: 4 });
    expect(c.suggestion).toHaveLength(4000);
    expect(c.rationale).toHaveLength(500);
    expect(compactFinding(finding(), 'detailed').suggestion).toBeNull();
  });
});

describe('sortFindings', () => {
  it('orders by severity, file, start line, then id, without touching the input', () => {
    const input = [
      finding({ id: 'e', severity: 'SUGGESTION', file: 'a.ts' }),
      finding({ id: 'd', severity: 'WARNING', file: 'b.ts', start_line: 1 }),
      finding({ id: 'c', severity: 'WARNING', file: 'a.ts', start_line: 9 }),
      finding({ id: 'b', severity: 'CRITICAL', file: 'z.ts' }),
      finding({ id: 'a', severity: 'WARNING', file: 'a.ts', start_line: 2 }),
      finding({ id: '0', severity: 'WARNING', file: 'a.ts', start_line: 2 }),
    ];
    expect(sortFindings(input).map((x) => x.id)).toEqual(['b', '0', 'a', 'c', 'd', 'e']);
    expect(input[0]?.id).toBe('e');
  });
});

describe('compactAgent and compactConvention', () => {
  it('drops the system prompt and clips the description to 160', () => {
    const a = compactAgent(agent({ description: 'd'.repeat(300) }));
    expect(Object.keys(a).sort()).toEqual(['description', 'enabled', 'id', 'model', 'name']);
    expect(a.description).toHaveLength(160);
    expect(JSON.stringify(a)).not.toContain('SECRET');
  });

  it('keeps the rule and its location, never the snippet', () => {
    const c = compactConvention(convention({ rule: 'x'.repeat(600), category: 'naming', evidence_start_line: 12 }));
    expect(c).toEqual({ rule: expect.any(String), category: 'naming', file: 'src/a.ts', line: 12, confidence: 0.9 });
    expect(c.rule).toHaveLength(500);
    expect(compactConvention(convention())).not.toHaveProperty('line');
  });
});

describe('toolOk / toolError', () => {
  it('toolOk carries the data twice: structured and as JSON text', () => {
    const r = toolOk({ a: 1 });
    expect(r.structuredContent).toEqual({ a: 1 });
    expect(JSON.parse(r.content[0]?.text ?? '')).toEqual({ a: 1 });
  });

  it('toolError is text with isError', () => {
    expect(toolError('nope')).toEqual({ content: [{ type: 'text', text: 'nope' }], isError: true });
  });
});
