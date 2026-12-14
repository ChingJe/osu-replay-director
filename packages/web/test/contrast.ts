/** WCAG 2 contrast between CSS colours, for the tests of the themes and the star colours. */

/** Red, green and blue 0–255 and alpha 0–1. */
export type Rgba = readonly [number, number, number, number];

/** Parses `#rgb`, `#rrggbb`, `#rrggbbaa`, `rgb(...)`, `rgba(...)` (comma or space syntax), `white`, `black` and `transparent`. */
export function parseColour(text: string): Rgba {
  const value = text.trim().toLowerCase();
  if (value === 'white') return [255, 255, 255, 1];
  if (value === 'black') return [0, 0, 0, 1];
  if (value === 'transparent') return [0, 0, 0, 0];
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(value);
  if (hex) {
    let digits = hex[1]!;
    if (digits.length === 3) digits = [...digits].map((d) => d + d).join('');
    const channel = (i: number): number => Number.parseInt(digits.slice(i, i + 2), 16);
    return [channel(0), channel(2), channel(4), digits.length === 8 ? channel(6) / 255 : 1];
  }
  const functional = /^rgba?\(([^)]*)\)$/.exec(value);
  if (functional) {
    const parts = functional[1]!.split(/[\s,/]+/).filter((part) => part !== '');
    const numbers = parts.map((part) =>
      part.endsWith('%') ? Number.parseFloat(part) / 100 : Number.parseFloat(part),
    );
    if (numbers.length === 3 || numbers.length === 4) {
      const [r, g, b, a = 1] = numbers as [number, number, number, number?];
      return [r, g, b, a];
    }
  }
  throw new Error(`Unsupported colour: ${text}`);
}

/** `top` drawn over the opaque `bottom`. */
export function composite(top: Rgba, bottom: Rgba): Rgba {
  const a = top[3];
  return [
    top[0] * a + bottom[0] * (1 - a),
    top[1] * a + bottom[1] * (1 - a),
    top[2] * a + bottom[2] * (1 - a),
    1,
  ];
}

function luminance([r, g, b]: Rgba): number {
  const linear = (c: number): number => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

/** The contrast ratio (1–21) of two opaque colours. */
export function contrast(a: Rgba | string, b: Rgba | string): number {
  const [x, y] = [a, b].map((c) => luminance(typeof c === 'string' ? parseColour(c) : c));
  return (Math.max(x!, y!) + 0.05) / (Math.min(x!, y!) + 0.05);
}
