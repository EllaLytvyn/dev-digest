/**
 * archive adapter — in-memory .zip reading for the skill import preview (M2).
 *
 * Only fflate's synchronous `unzipSync` is used: nothing touches the disk and
 * nothing is executed. The `filter` callback sees EVERY central-directory entry
 * (name, sizes, compression method) before anything is inflated, so all limits
 * are enforced there:
 *   - entry count (`maxEntries`) — counted over all entries;
 *   - only entries the caller `want`s are inflated; everything else is listed by
 *     name only;
 *   - wanted entries: stored (0) / deflate (8) only, declared size ≤
 *     `maxEntryBytes`, running total ≤ `maxTotalBytes`.
 * fflate inflates a wanted entry into a buffer of exactly its declared
 * `originalSize` (no growth), so a header that lies about its size cannot blow
 * up memory (zip-bomb guard).
 *
 * Swappable in tests via `ContainerOverrides.archive`.
 */
import { unzipSync, type Unzipped } from 'fflate';

export interface ArchiveLimits {
  maxEntries: number;
  maxEntryBytes: number;
  maxTotalBytes: number;
}

export interface ArchiveListing {
  /** Every entry name in central-directory order (directories included). */
  names: string[];
  /** Inflated bytes of the wanted entries only. */
  files: Record<string, Uint8Array>;
}

export interface ArchiveReader {
  /** True when the bytes start with a zip local-file-header signature (PK\x03\x04). */
  isZip(bytes: Uint8Array): boolean;
  /** List all entries and inflate only those `want` accepts. Throws `ArchiveError`. */
  readZip(bytes: Uint8Array, want: (name: string) => boolean, limits: ArchiveLimits): ArchiveListing;
}

/** A human-readable reason the archive was rejected (the service maps it to 422). */
export class ArchiveError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ArchiveError';
  }
}

const STORED = 0;
const DEFLATE = 8;
const MAX_NAME_IN_MESSAGE = 120;

function shortName(name: string): string {
  return name.length > MAX_NAME_IN_MESSAGE ? `${name.slice(0, MAX_NAME_IN_MESSAGE)}…` : name;
}

function kib(bytes: number): string {
  return `${Math.round(bytes / 1024)} KB`;
}

export class FflateArchiveReader implements ArchiveReader {
  isZip(bytes: Uint8Array): boolean {
    return (
      bytes.length >= 4 &&
      bytes[0] === 0x50 &&
      bytes[1] === 0x4b &&
      bytes[2] === 0x03 &&
      bytes[3] === 0x04
    );
  }

  readZip(
    bytes: Uint8Array,
    want: (name: string) => boolean,
    limits: ArchiveLimits,
  ): ArchiveListing {
    const names: string[] = [];
    let total = 0;
    let files: Unzipped;
    try {
      files = unzipSync(bytes, {
        filter: (entry) => {
          names.push(entry.name);
          if (names.length > limits.maxEntries) {
            throw new ArchiveError(`Archive has more than ${limits.maxEntries} entries`);
          }
          if (!want(entry.name)) return false;
          if (entry.compression !== STORED && entry.compression !== DEFLATE) {
            throw new ArchiveError(
              `"${shortName(entry.name)}" uses an unsupported compression method (${entry.compression}); only stored and deflate are allowed`,
            );
          }
          // `size` bounds a stored entry's slice, `originalSize` the inflate buffer.
          const declared = Math.max(entry.size, entry.originalSize);
          if (declared > limits.maxEntryBytes) {
            throw new ArchiveError(
              `"${shortName(entry.name)}" is larger than ${kib(limits.maxEntryBytes)}`,
            );
          }
          total += declared;
          if (total > limits.maxTotalBytes) {
            throw new ArchiveError(`Archive content is larger than ${kib(limits.maxTotalBytes)}`);
          }
          return true;
        },
      });
    } catch (err) {
      if (err instanceof ArchiveError) throw err;
      throw new ArchiveError('Not a readable .zip archive');
    }
    return { names, files };
  }
}
