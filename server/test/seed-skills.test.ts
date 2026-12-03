import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { TEST_QUALITY_REVIEWER_PROMPT } from '../src/db/seed-prompts.js';
import { SEED_SKILLS, TEST_QUALITY_SKILLS } from '../src/db/seed-skills.js';
import { SkillInput } from '../src/vendor/shared/contracts/knowledge.js';

/** The seed and docs/ hold the same texts; this fails when one copy is edited alone. */
const doc = (path: string) => readFileSync(new URL(`../../docs/${path}`, import.meta.url), 'utf8');
const byName = (name: string) => SEED_SKILLS.find((s) => s.name === name)!;

describe('seeded skills', () => {
  it('have unique names and satisfy the API contract', () => {
    expect(new Set(SEED_SKILLS.map((s) => s.name)).size).toBe(SEED_SKILLS.length);
    for (const s of SEED_SKILLS) expect(SkillInput.safeParse(s).success, s.name).toBe(true);
  });

  it('every skill linked to Test Quality Reviewer is in the catalog', () => {
    for (const name of TEST_QUALITY_SKILLS) expect(byName(name), name).toBeDefined();
  });

  it('imported skills start disabled (D3)', () => {
    const imported = SEED_SKILLS.filter((s) => s.source === 'imported_file');
    expect(imported.map((s) => s.name)).toEqual(['edge-cases']);
    expect(imported.every((s) => !s.enabled)).toBe(true);
  });

  it.each(['uncovered-branches', 'over-mocking', 'flaky-tests'])('%s mirrors its lab file', (name) => {
    const md = doc(`labs/m2-skills/${name}.md`);
    const skill = byName(name);
    expect(md).toContain(`| Description | \`${skill.description}\` |`);
    expect(md).toContain(`| Type | \`${skill.type}\` |`);
    expect(md).toContain(`\`\`\`\`markdown\n${skill.body}\n\`\`\`\``);
  });

  it('edge-cases mirrors its import file', () => {
    const [, front, body] = doc('labs/m2-skills/edge-cases.md').match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/)!;
    const skill = byName('edge-cases');
    expect(front).toContain(skill.description);
    expect(body!.trim()).toBe(skill.body);
  });

  it('the Test Quality Reviewer prompt mirrors docs/agent-prompts', () => {
    expect(TEST_QUALITY_REVIEWER_PROMPT).toBe(doc('agent-prompts/test-quality-reviewer.md').trim());
  });
});
