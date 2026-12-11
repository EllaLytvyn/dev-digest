import { describe, it, expect } from 'vitest';
import type { PromptSectionMeta } from '@devdigest/reviewer-core';
import { toPromptLogRecord, formatPromptLogLine, type PromptLogInput } from '../src/platform/prompt-log.js';

const section = (over: Partial<PromptSectionMeta> = {}): PromptSectionMeta => ({
  name: 'diff',
  source: 'diff',
  trust: 'untrusted',
  chars: 1200,
  approxTokens: 300,
  truncated: false,
  itemCount: 1,
  items: [{ label: 'src/config.ts', chars: 1100 }],
  fingerprint: 'abcdef01',
  ...over,
});

const input = (sections: PromptSectionMeta[] = [section()]): PromptLogInput => ({
  component: 'review',
  provider: 'openai',
  model: 'gpt-4.1',
  mode: 'single-pass',
  chunk: { index: 0, count: 1, label: 'all files' },
  sections,
  totalChars: 12345,
  approxTokens: 3087,
  tokenEstimate: 'chars/4',
});

describe('prompt-log', () => {
  it('basic drops verbose-only fields', () => {
    const rec = toPromptLogRecord(input(), { correlationId: 'c1', runId: 'r1' }, { verbose: false });
    expect(rec.detail).toBe('basic');
    expect(rec.event).toBe('prompt_assembly');
    expect(rec.runId).toBe('r1');
    expect(rec.sections[0]).not.toHaveProperty('fingerprint');
    expect(rec.sections[0]).not.toHaveProperty('items');
  });

  it('verbose keeps paths, sizes, fingerprints only', () => {
    const rec = toPromptLogRecord(input(), { correlationId: 'c1' }, { verbose: true });
    expect(rec.detail).toBe('verbose');
    expect(rec.sections[0]!.items![0]).toEqual({ label: 'src/config.ts', chars: 1100 });
    expect(rec.sections[0]!.fingerprint).toMatch(/^[0-9a-f]{8}$/);
  });

  it('unknown keys are not copied', () => {
    const dirty = input([{ ...section(), content: 'sk_live_xxx' } as PromptSectionMeta]);
    const withRoot = { ...dirty, content: 'sk_live_xxx' } as PromptLogInput;
    for (const verbose of [false, true]) {
      const rec = toPromptLogRecord(withRoot, { correlationId: 'c1' }, { verbose });
      expect(JSON.stringify(rec)).not.toContain('sk_live_xxx');
    }
  });

  it('labels are capped', () => {
    const long = 'x'.repeat(1000);
    const rec = toPromptLogRecord(input([section({ items: [{ label: long, chars: 1 }] })]), {}, { verbose: true });
    expect(rec.sections[0]!.items![0]!.label.length).toBeLessThanOrEqual(200);
    expect(rec.correlationId).toBeNull();
  });

  it('formatPromptLogLine is a content-free summary', () => {
    const rec = toPromptLogRecord(input(), { correlationId: 'c1' }, { verbose: false });
    const line = formatPromptLogLine(rec);
    expect(line).toContain('[review]');
    expect(line).toContain('gpt-4.1');
    expect(line).toContain('chars/4');
    expect(line).toContain('chunk 1/1');
    expect(line).toContain('12 345 ch');
  });
});
