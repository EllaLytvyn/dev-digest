/** Number of lines in a value (an empty value is one line). */
export function lineCount(value: string): number {
  return value.split("\n").length;
}

/** Gutter text for a value: "1\n2\n…\nN", one number per line (at least one line). */
export function gutterText(value: string): string {
  return Array.from({ length: lineCount(value) }, (_, i) => String(i + 1)).join("\n");
}
