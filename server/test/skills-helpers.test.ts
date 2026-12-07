import { describe, it, expect } from 'vitest';
import {
  SkillImportError,
  decodeText,
  decodeUpload,
  ignoredEntries,
  isSafeEntryName,
  isSkillContentChange,
  parseFrontmatter,
  parseSkillMarkdown,
  pickCoreEntry,
  ratio,
  toSkillDto,
  uploadKind,
} from '../src/modules/skills/helpers.js';
import { MAX_UPLOAD_BASE64_CHARS } from '../src/modules/skills/constants.js';
import type { SkillRow } from '../src/db/rows.js';

const enc = (s: string) => new TextEncoder().encode(s);

describe('skills helpers — DTO and version rule', () => {
  const row: SkillRow = {
    id: 's1',
    workspaceId: 'w1',
    name: 'edge-cases',
    description: 'Flag happy-path-only tests.',
    type: 'rubric',
    source: 'manual',
    body: 'Body',
    enabled: true,
    version: 3,
    evidenceFiles: null,
    createdAt: new Date('2026-12-01T00:00:00Z'),
  };

  it('maps a row and merges computed fields', () => {
    expect(toSkillDto(row, { agent_count: 2, pull_rate: null })).toEqual({
      id: 's1',
      name: 'edge-cases',
      description: 'Flag happy-path-only tests.',
      type: 'rubric',
      source: 'manual',
      body: 'Body',
      enabled: true,
      version: 3,
      evidence_files: null,
      agent_count: 2,
      pull_rate: null,
    });
  });

  it('only a real content change bumps the version', () => {
    expect(isSkillContentChange(row, { body: 'Body 2' })).toBe(true);
    expect(isSkillContentChange(row, { type: 'security' })).toBe(true);
    expect(isSkillContentChange(row, { name: 'edge-cases' })).toBe(false);
    expect(isSkillContentChange(row, {})).toBe(false);
  });

  it('ratio is null without a denominator', () => {
    expect(ratio(1, 0)).toBeNull();
    expect(ratio(2, 3)).toBeCloseTo(2 / 3);
  });
});

describe('skills helpers — upload', () => {
  it('classifies uploads by extension', () => {
    expect(uploadKind('a.md')).toBe('markdown');
    expect(uploadKind('A.MARKDOWN')).toBe('markdown');
    expect(uploadKind('skill.zip')).toBe('zip');
    expect(uploadKind('setup.exe')).toBeNull();
    expect(uploadKind('noext')).toBeNull();
  });

  it('decodes base64 and rejects oversize / invalid input before decoding', () => {
    expect(new TextDecoder().decode(decodeUpload(Buffer.from('hi').toString('base64')))).toBe('hi');
    expect(() => decodeUpload('A'.repeat(MAX_UPLOAD_BASE64_CHARS + 4))).toThrow(/1 MB/);
    expect(() => decodeUpload('not base64!')).toThrow(SkillImportError);
  });

  it('decodes UTF-8, strips the BOM, rejects binary', () => {
    expect(decodeText(new Uint8Array([0xef, 0xbb, 0xbf, ...enc('# Hi')]))).toBe('# Hi');
    expect(() => decodeText(new Uint8Array([0xff, 0xfe, 0x00]))).toThrow(/UTF-8/);
    expect(() => decodeText(enc('a\0b'))).toThrow(/binary/);
  });
});

describe('skills helpers — archive entries', () => {
  it('rejects unsafe entry names', () => {
    expect(isSafeEntryName('skill/SKILL.md')).toBe(true);
    expect(isSafeEntryName('../SKILL.md')).toBe(false);
    expect(isSafeEntryName('a/../../SKILL.md')).toBe(false);
    expect(isSafeEntryName('/etc/SKILL.md')).toBe(false);
    expect(isSafeEntryName('a\\SKILL.md')).toBe(false);
    expect(isSafeEntryName('C:SKILL.md')).toBe(false);
    expect(isSafeEntryName('a\0.md')).toBe(false);
  });

  it('picks the shallowest SKILL.md, case-insensitive', () => {
    expect(pickCoreEntry(['a/b/SKILL.md', 'a/skill.md', 'README.md'])).toBe('a/skill.md');
  });

  it('skips __MACOSX, ._ files and traversal names', () => {
    expect(
      pickCoreEntry(['__MACOSX/SKILL.md', '._SKILL.md', '../SKILL.md', 'pkg/SKILL.md']),
    ).toBe('pkg/SKILL.md');
  });

  it('falls back to the single .md, else null (none or ambiguous)', () => {
    expect(pickCoreEntry(['rules.md', 'run.sh'])).toBe('rules.md');
    expect(pickCoreEntry(['a.md', 'b.md'])).toBeNull();
    expect(pickCoreEntry(['run.sh'])).toBeNull();
    expect(pickCoreEntry(['a/SKILL.md', 'b/SKILL.md'])).toBeNull();
  });

  it('lists everything but the core, directories and macOS junk', () => {
    expect(
      ignoredEntries(['SKILL.md', 'scripts/', 'scripts/run.sh', '__MACOSX/._x', 'h.py'], 'SKILL.md'),
    ).toEqual(['scripts/run.sh', 'h.py']);
  });
});

describe('skills helpers — frontmatter and parsing', () => {
  it('parses key: value, quotes and block scalars', () => {
    const fm = parseFrontmatter(
      [
        '---',
        'name: "edge-cases"',
        "type: 'rubric'",
        'description: >',
        '  Flag tests that',
        '  cover only the happy path.',
        'notes: |',
        '  line one',
        '  line two',
        'tags:',
        '  - a',
        '---',
        'Body here',
      ].join('\n'),
    );
    expect(fm.data.get('name')).toBe('edge-cases');
    expect(fm.data.get('type')).toBe('rubric');
    expect(fm.data.get('description')).toBe('Flag tests that cover only the happy path.');
    expect(fm.data.get('notes')).toBe('line one\nline two');
    expect(fm.data.has('tags')).toBe(false);
    expect(fm.body.trim()).toBe('Body here');
  });

  it('treats text without a closed fence as body', () => {
    expect(parseFrontmatter('---\nname: x\nno close').data.size).toBe(0);
  });

  it('builds a skill from full frontmatter without warnings', () => {
    const p = parseSkillMarkdown(
      '---\nname: edge-cases\ndescription: Flag it.\ntype: rubric\n---\n\n# Edge cases\n\nRule.\n',
      'x.md',
    );
    expect(p).toEqual({
      name: 'edge-cases',
      description: 'Flag it.',
      type: 'rubric',
      body: '# Edge cases\n\nRule.',
      warnings: [],
    });
  });

  it('falls back: name ← heading → filename; description and type warn', () => {
    const fromHeading = parseSkillMarkdown('# My Rule\n\nDo X.', 'file.md');
    expect(fromHeading.name).toBe('My Rule');
    expect(fromHeading.description).toBe('');
    expect(fromHeading.type).toBe('custom');
    expect(fromHeading.warnings).toHaveLength(2);

    expect(parseSkillMarkdown('Do X.', 'dir/my-skill.md').name).toBe('my-skill');
  });

  it('maps an unknown type to custom with a warning', () => {
    const p = parseSkillMarkdown('---\ntype: magic\ndescription: d\n---\nBody', 'a.md');
    expect(p.type).toBe('custom');
    expect(p.warnings.join(' ')).toMatch(/Unknown type "magic"/);
  });

  it('rejects an empty body', () => {
    expect(() => parseSkillMarkdown('---\nname: x\n---\n   \n', 'a.md')).toThrow(/empty/);
  });

  it('ignores __proto__ keys safely', () => {
    const fm = parseFrontmatter('---\n__proto__: polluted\n---\nb');
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(fm.data.get('__proto__')).toBe('polluted');
  });
});
