/** Reading CSS `light-dark(<light>, <dark>)` values, for the tests of the tokens. */

/** The index just past the `)` that closes the `(` at `open`. */
function closing(value: string, open: number): number {
  let depth = 0;
  for (let at = open; at < value.length; at++) {
    if (value[at] === '(') depth++;
    if (value[at] === ')' && --depth === 0) return at + 1;
  }
  throw new Error(`Unbalanced parentheses in ${value}`);
}

/** The two arguments of the `light-dark(` that starts at `start`, and the index it ends at. */
function arguments_(value: string, start: number): { light: string; dark: string; end: number } {
  const open = start + 'light-dark'.length;
  const end = closing(value, open);
  const inner = value.slice(open + 1, end - 1);
  let depth = 0;
  for (let at = 0; at < inner.length; at++) {
    if (inner[at] === '(') depth++;
    if (inner[at] === ')') depth--;
    if (inner[at] === ',' && depth === 0) {
      return { light: inner.slice(0, at).trim(), dark: inner.slice(at + 1).trim(), end };
    }
  }
  throw new Error(`light-dark() needs two arguments: ${value}`);
}

/** The `[light, dark]` argument pairs of every `light-dark()` in `value`, nested ones included. */
export function lightDarkPairs(value: string): [string, string][] {
  const pairs: [string, string][] = [];
  for (
    let at = value.indexOf('light-dark(');
    at !== -1;
    at = value.indexOf('light-dark(', at + 1)
  ) {
    const { light, dark } = arguments_(value, at);
    pairs.push([light, dark]);
  }
  return pairs;
}

/** `value` with every `light-dark()` replaced by the argument of `scheme` (innermost last). */
export function pickScheme(value: string, scheme: 'dark' | 'light'): string {
  const at = value.indexOf('light-dark(');
  if (at === -1) return value;
  const { light, dark, end } = arguments_(value, at);
  const picked = scheme === 'light' ? light : dark;
  return pickScheme(value.slice(0, at) + picked + value.slice(end), scheme);
}
