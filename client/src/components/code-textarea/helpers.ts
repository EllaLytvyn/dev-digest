/** Gutter text for a value: "1\n2\n…\nN", one number per line (at least one line). */
export function gutterText(value: string): string {
  const count = value.split("\n").length;
  return Array.from({ length: count }, (_, i) => String(i + 1)).join("\n");
}
