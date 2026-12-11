import { describe, it, expect } from 'vitest';
import { assemblePrompt, describeSection, fingerprint } from '../src/index.js';

describe('prompt-report', () => {
  it('sections carry sizes, never content', () => {
    const { sections, messages } = assemblePrompt({
      system: 'You are a reviewer',
      task: 'Review PR #1',
      prDescription: 'PR-BODY-33 ' + 'x'.repeat(5000),
      skills: ['SKILL-BODY-55'],
      specs: ['SPEC-SECRET-91'],
      diff: '+  stripeKey: "sk_live_xxx"',
    });
    const json = JSON.stringify(sections);
    for (const m of ['sk_live_xxx', 'SPEC-SECRET-91', 'SKILL-BODY-55', 'PR-BODY-33']) {
      expect(json).not.toContain(m);
    }
    expect(sections.map((s) => s.name)).toEqual([
      'system', 'injection_guard', 'task', 'pr_description', 'skills', 'specs', 'diff',
    ]);
    const sum = sections.reduce((n, s) => n + s.chars, 0);
    expect(sum).toBeLessThanOrEqual(messages[0]!.content.length + messages[1]!.content.length);
    expect(sections.find((s) => s.name === 'pr_description')!.truncated).toBe(true);
  });

  it('fingerprint is withheld for short text and deterministic otherwise', () => {
    expect(fingerprint('a'.repeat(63))).toBeUndefined();
    const fp = fingerprint('a'.repeat(64));
    expect(fp).toMatch(/^[0-9a-f]{8}$/);
    expect(fingerprint('a'.repeat(64))).toBe(fp);
  });

  it('fingerprint threshold counts content, not the heading/wrapper', () => {
    const wrapped = (n: number) => `## PR title (wrapped)\n<untrusted source="pr-title">\n${'t'.repeat(n)}\n</untrusted>`;
    const base = { name: 'pr_title', source: 'pr-author', trust: 'untrusted' as const };
    const short = describeSection({ ...base, rendered: wrapped(10), contentChars: 10 });
    expect(wrapped(10).length).toBeGreaterThan(64);
    expect(short.fingerprint).toBeUndefined();
    expect(short.chars).toBe(wrapped(10).length);
    expect(describeSection({ ...base, rendered: wrapped(64), contentChars: 64 }).fingerprint).toMatch(
      /^[0-9a-f]{8}$/,
    );

    const { sections } = assemblePrompt({ system: 's', prDescription: 'short', diff: 'd' });
    const pr = sections.find((s) => s.name === 'pr_description')!;
    expect(pr.fingerprint).toBeUndefined();
  });
});
