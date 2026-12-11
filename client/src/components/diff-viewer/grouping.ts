/* Pure grouping of PR files by Smart Diff role. */
import type { SmartDiff, SmartDiffRole } from "@devdigest/shared";
import type { PrFile } from "@/lib/types";
import { ROLE_ORDER } from "./constants";

export interface FileGroup {
  role: SmartDiffRole;
  files: PrFile[];
  /** Number of files (not findings) in the group that carry at least one finding line. */
  filesWithFindings: number;
}

/** Paths of files that have findings in the last review. */
export function findingPaths(smartDiff: SmartDiff | null | undefined): Set<string> {
  const out = new Set<string>();
  for (const g of smartDiff?.groups ?? []) {
    for (const f of g.files) if (f.finding_lines.length > 0) out.add(f.path);
  }
  return out;
}

/** Group `files` by role in ROLE_ORDER; empty groups are dropped, unknown files fall into `core`. */
export function groupFiles(smartDiff: SmartDiff, files: PrFile[]): FileGroup[] {
  const roleByPath = new Map<string, SmartDiffRole>();
  for (const g of smartDiff.groups) for (const f of g.files) roleByPath.set(f.path, g.role);
  const withFindings = findingPaths(smartDiff);

  const buckets = new Map<SmartDiffRole, PrFile[]>(ROLE_ORDER.map((r) => [r, []]));
  for (const file of files) buckets.get(roleByPath.get(file.path) ?? "core")?.push(file);

  const groups: FileGroup[] = [];
  for (const role of ROLE_ORDER) {
    const list = buckets.get(role) ?? [];
    if (list.length === 0) continue;
    groups.push({
      role,
      files: list,
      filesWithFindings: list.filter((f) => withFindings.has(f.path)).length,
    });
  }
  return groups;
}
