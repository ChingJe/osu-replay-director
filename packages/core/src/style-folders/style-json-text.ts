/** An array of two values, each on a line of its own, as `JSON.stringify` indents it. */
const PAIR = /\[\n +(\S[^\n]*),\n +(\S[^\n]*)\n +\]/g;
/** The longest pair written on one line, characters of its two values. */
const PAIR_LENGTH = 80;

/**
 * The text of a `style.json` a program writes for a person to edit: indented, with each point (two
 * short values) on one line.
 */
export function styleJsonText(value: unknown): string {
  const text = JSON.stringify(value, null, 2).replace(PAIR, (whole, a: string, b: string) =>
    a.length + b.length <= PAIR_LENGTH ? `[${a}, ${b}]` : whole,
  );
  return `${text}\n`;
}
