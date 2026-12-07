/** `2026-05-30T12:00:00Z` → `2026-05-30` (UTC, as stored). */
export function formatDay(iso: string): string {
  return iso.slice(0, 10);
}
