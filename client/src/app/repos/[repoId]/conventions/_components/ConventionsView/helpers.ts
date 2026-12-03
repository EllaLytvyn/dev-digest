const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export type Ago = { unit: "now" | "minutes" | "hours" | "days"; count: number };

/** How long ago, in the largest whole unit. */
export function ago(iso: string, now: number): Ago {
  const ms = Math.max(0, now - Date.parse(iso));
  if (ms < MINUTE) return { unit: "now", count: 0 };
  if (ms < HOUR) return { unit: "minutes", count: Math.floor(ms / MINUTE) };
  if (ms < DAY) return { unit: "hours", count: Math.floor(ms / HOUR) };
  return { unit: "days", count: Math.floor(ms / DAY) };
}
