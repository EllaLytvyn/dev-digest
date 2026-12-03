import { describe, it, expect } from 'vitest';
import { renderSkill, selectPromptSkills, taskLine } from '../src/modules/reviews/helpers.js';

/**
 * Unit coverage for the review task-line. The key invariant: our trusted
 * instruction always tells the model to review the whole diff and never
 * withhold a security/correctness finding — no matter what the PR text claims.
 */

describe('taskLine', () => {
  const pull = { number: 3, title: 'test: vulnerable fixture', author: 'burnjohn' } as never;

  it('names the PR being reviewed', () => {
    const line = taskLine(pull);
    expect(line).toContain('#3');
    expect(line).toContain('test: vulnerable fixture');
  });

  it('keeps the non-negotiable "never withhold security" rule', () => {
    const line = taskLine(pull);
    expect(line).toMatch(/never .*withhold .*(or downgrade )?.*security/i);
    expect(line).toMatch(/review the entire diff/i);
  });
});

describe('selectPromptSkills', () => {
  const sk = (name: string, enabled: boolean) => ({ name, description: '', body: 'b', enabled });

  it('keeps only enabled skills, in the given (link) order, and counts the rest', () => {
    const { active, skipped } = selectPromptSkills([sk('c', true), sk('b', false), sk('a', true)]);
    expect(active.map((s) => s.name)).toEqual(['c', 'a']);
    expect(skipped).toBe(1);
  });

  it('returns nothing for an agent without skills', () => {
    expect(selectPromptSkills([])).toEqual({ active: [], skipped: 0 });
  });
});

describe('renderSkill', () => {
  it('renders a `### name` sub-block with the description above the body', () => {
    expect(renderSkill({ name: ' edge-cases ', description: 'Flag happy-path-only tests.', body: '\n# Rule\nCheck 0.\n' }))
      .toBe('### edge-cases\nFlag happy-path-only tests.\n\n# Rule\nCheck 0.');
  });

  it('omits an empty description line', () => {
    expect(renderSkill({ name: 'x', description: '  ', body: 'body' })).toBe('### x\n\nbody');
  });

  // AC-S14 — the SHARED example: client/src mirrors renderSkill for the Preview
  // tab and asserts the identical string, so the two formats cannot drift.
  it('matches the shared server/client Preview example', () => {
    expect(
      renderSkill({
        name: 'edge-cases',
        description: 'Flag happy-path-only tests.',
        body: '# Rule\nCheck 0, 1 and max.',
      }),
    ).toBe('### edge-cases\nFlag happy-path-only tests.\n\n# Rule\nCheck 0, 1 and max.');
  });
});
