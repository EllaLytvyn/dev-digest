import { describe, it, expect } from 'vitest';
import { zipSync, strToU8, type Zippable } from 'fflate';
import { ArchiveError, FflateArchiveReader } from '../src/adapters/archive/index.js';
import { ARCHIVE_LIMITS } from '../src/modules/skills/constants.js';

const reader = new FflateArchiveReader();

describe('FflateArchiveReader', () => {
  it('detects the zip magic bytes', () => {
    expect(reader.isZip(zipSync({ 'a.md': strToU8('x') }))).toBe(true);
    expect(reader.isZip(strToU8('# not a zip'))).toBe(false);
    expect(reader.isZip(new Uint8Array([0x50, 0x4b]))).toBe(false);
  });

  it('lists every entry and inflates only the wanted one', () => {
    const zip = zipSync({
      'SKILL.md': strToU8('# Skill'),
      'scripts/run.sh': strToU8('rm -rf /'),
      'helper.py': strToU8('print(1)'),
    });
    const out = reader.readZip(zip, (n) => n === 'SKILL.md', ARCHIVE_LIMITS);
    expect(out.names.sort()).toEqual(['SKILL.md', 'helper.py', 'scripts/run.sh']);
    expect(Object.keys(out.files)).toEqual(['SKILL.md']);
    expect(new TextDecoder().decode(out.files['SKILL.md'])).toBe('# Skill');
  });

  it('rejects more than maxEntries entries', () => {
    const files: Zippable = {};
    for (let i = 0; i <= ARCHIVE_LIMITS.maxEntries; i++) files[`f${i}.txt`] = strToU8('x');
    expect(() => reader.readZip(zipSync(files), () => false, ARCHIVE_LIMITS)).toThrow(
      /more than 500 entries/,
    );
  });

  it('rejects an oversized wanted entry but ignores an oversized unwanted one', () => {
    const big = new Uint8Array(ARCHIVE_LIMITS.maxEntryBytes + 1).fill(97);
    const zip = zipSync({ 'SKILL.md': big, 'other.bin': big });
    expect(() => reader.readZip(zip, (n) => n === 'SKILL.md', ARCHIVE_LIMITS)).toThrow(
      /larger than 256 KB/,
    );
    expect(reader.readZip(zip, () => false, ARCHIVE_LIMITS).names).toHaveLength(2);
  });

  it('enforces the total of wanted entries', () => {
    const chunk = new Uint8Array(200).fill(97);
    const zip = zipSync({ 'a.md': chunk, 'b.md': chunk });
    const limits = { maxEntries: 10, maxEntryBytes: 1000, maxTotalBytes: 300 };
    expect(() => reader.readZip(zip, () => true, limits)).toThrow(/Archive content is larger/);
  });

  it('never inflates past the declared size (lying header / zip bomb)', () => {
    // 4 MB of 'a' deflates to a few KB; then claim it is only 10 bytes.
    const zip = zipSync({ 'SKILL.md': new Uint8Array(4 * 1024 * 1024).fill(97) }, { level: 9 });
    const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
    for (let i = 0; i + 4 <= zip.length; i++) {
      const sig = view.getUint32(i, true);
      if (sig === 0x04034b50) view.setUint32(i + 22, 10, true); // local header
      if (sig === 0x02014b50) view.setUint32(i + 24, 10, true); // central directory
    }
    let out: Uint8Array | undefined;
    try {
      out = reader.readZip(zip, () => true, ARCHIVE_LIMITS).files['SKILL.md'];
    } catch (err) {
      expect(err).toBeInstanceOf(ArchiveError);
    }
    if (out) expect(out.length).toBeLessThanOrEqual(10);
  });

  it('wraps non-zip bytes in ArchiveError', () => {
    const bytes = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3, 4, 5]);
    expect(() => reader.readZip(bytes, () => true, ARCHIVE_LIMITS)).toThrow(ArchiveError);
    expect(() => reader.readZip(bytes, () => true, ARCHIVE_LIMITS)).toThrow(
      'Not a readable .zip archive',
    );
  });
});
