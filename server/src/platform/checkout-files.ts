import { readdir } from 'node:fs/promises';
import type { Dirent } from 'node:fs';
import { join } from 'node:path';

export interface FindCheckoutFilesOptions {
  /** Folders below the root to look into (0 = root only). */
  maxDepth: number;
  excludedDirs: readonly string[];
  limit: number;
}

/**
 * Repo-relative paths whose base name passes `matches`, shallowest first. Symlinks,
 * dot-folders and `excludedDirs` are skipped: a clone is untrusted input.
 */
export async function findCheckoutFiles(
  root: string,
  matches: (baseName: string) => boolean,
  opts: FindCheckoutFilesOptions,
): Promise<string[]> {
  const found: string[] = [];
  let level: string[] = [''];
  for (let depth = 0; depth <= opts.maxDepth && found.length < opts.limit; depth++) {
    const next: string[] = [];
    for (const dir of level) {
      let entries: Dirent[];
      try {
        entries = (await readdir(join(root, dir), { withFileTypes: true })) as Dirent[];
      } catch {
        continue; // unreadable folder: skip it
      }
      entries.sort((a, b) => (a.name < b.name ? -1 : 1));
      for (const entry of entries) {
        const rel = dir ? `${dir}/${entry.name}` : entry.name;
        if (entry.isDirectory()) {
          if (!entry.name.startsWith('.') && !opts.excludedDirs.includes(entry.name)) next.push(rel);
        } else if (entry.isFile() && matches(entry.name) && found.length < opts.limit) {
          found.push(rel);
        }
      }
    }
    level = next;
  }
  return found;
}
