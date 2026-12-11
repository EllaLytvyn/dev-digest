/* Review-finding support for the DiffViewer: pure helpers + the API shape the
   viewer needs. React bits live in FindingComment / OutsideDiffFindings. */
import type { FindingRecord, FindingActionKind } from "@devdigest/shared";
import { SEVERITY_ORDER } from "@/lib/findings";
import { lineKey } from "./comments";

/** What the viewer needs to render findings inline and act on them. */
export interface DiffFindingApi {
  findings: FindingRecord[];
  /** When false, finding comments are hidden (stripe + label stay). */
  show: boolean;
  pendingId: string | null;
  onAction(f: FindingRecord, action: FindingActionKind): void;
}

/** `RIGHT:<start_line>` — the key a finding is matched on (same space as comment threads). */
export function findingKey(f: Pick<FindingRecord, "start_line">): string | null {
  return lineKey("RIGHT", f.start_line);
}

/** Split a file's findings into ones anchored to a rendered line and ones outside the diff. */
export function partitionFindings(
  fileFindings: FindingRecord[],
  renderedKeys: Set<string>,
): { matched: Map<string, FindingRecord[]>; outside: FindingRecord[] } {
  const matched = new Map<string, FindingRecord[]>();
  const outside: FindingRecord[] = [];
  for (const f of fileFindings) {
    const key = findingKey(f);
    if (key && renderedKeys.has(key)) {
      const list = matched.get(key) ?? [];
      list.push(f);
      matched.set(key, list);
    } else {
      outside.push(f);
    }
  }
  return { matched, outside };
}

/** The most severe finding of a non-empty list (colours the stripe). */
export function topSeverity(list: FindingRecord[]): FindingRecord["severity"] {
  let best = list[0]!.severity;
  for (const f of list) {
    if ((SEVERITY_ORDER[f.severity] ?? 9) < (SEVERITY_ORDER[best] ?? 9)) best = f.severity;
  }
  return best;
}
