import { NAME_MAX } from "./constants";

const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export function isSlug(name: string): boolean {
  return name.length <= NAME_MAX && SLUG_RE.test(name);
}

/** `base`, or `base-2`, `base-3`… when it is taken. */
export function freeName(base: string, taken: readonly string[]): string {
  if (!taken.includes(base)) return base;
  let n = 2;
  while (taken.includes(`${base}-${n}`)) n++;
  return `${base}-${n}`;
}

/** Keep the body's `# name` title in step with the name; any other first line is left alone. */
export function retitle(body: string, from: string, to: string): string {
  const title = `# ${from}`;
  const rest = body.slice(title.length);
  return body.startsWith(title) && (rest === "" || rest.startsWith("\n")) ? `# ${to}${rest}` : body;
}
