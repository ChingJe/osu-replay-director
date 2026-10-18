/**
 * A procedural stroke font for the digits and the few capital letters the
 * skin needs. Every glyph is a set of centre lines (straight segments and
 * circular arcs) drawn with a round pen, so one definition serves every
 * weight. Coordinates are in units of the cap height: y = 0 is the top of a
 * digit, y = 1 the baseline, y grows downwards.
 */

import { arcPoints, disc, strokes, union, type Polyline, type Sdf } from './raster.ts';

type Primitive =
  | { kind: 'line'; points: readonly (readonly [number, number])[] }
  | { kind: 'arc'; cx: number; cy: number; r: number; a0: number; a1: number }
  /** A filled dot whose radius is a multiple of the pen width. */
  | { kind: 'dot'; x: number; y: number; scale: number };

interface Glyph {
  /** Width of the centre lines, in cap heights. */
  readonly width: number;
  readonly parts: readonly Primitive[];
}

const line = (...points: [number, number][]): Primitive => ({ kind: 'line', points });
/** Angles in degrees, measured clockwise from +x because y points down. */
const arc = (cx: number, cy: number, r: number, a0: number, a1: number): Primitive => ({
  kind: 'arc',
  cx,
  cy,
  r,
  a0,
  a1,
});
const circle = (cx: number, cy: number, r: number): Primitive => arc(cx, cy, r, 0, 360);
const dot = (x: number, y: number, scale = 0.75): Primitive => ({ kind: 'dot', x, y, scale });

const P_BOWL: Primitive[] = [
  line([0, 1], [0, 0], [0.29, 0]),
  arc(0.29, 0.27, 0.27, 270, 450),
  line([0.29, 0.54], [0, 0.54]),
];

const GLYPHS: Readonly<Record<string, Glyph>> = {
  '0': {
    width: 0.6,
    parts: [
      arc(0.3, 0.3, 0.3, 180, 360),
      line([0.6, 0.3], [0.6, 0.7]),
      arc(0.3, 0.7, 0.3, 0, 180),
      line([0, 0.7], [0, 0.3]),
    ],
  },
  '1': { width: 0.34, parts: [line([0.34, 0], [0.34, 1]), line([0.34, 0], [0.06, 0.2])] },
  '2': {
    width: 0.6,
    parts: [arc(0.3, 0.3, 0.3, 180, 385), line([0.572, 0.427], [0, 1], [0.6, 1])],
  },
  '3': { width: 0.6, parts: [arc(0.29, 0.23, 0.23, 205, 450), arc(0.3, 0.73, 0.27, -90, 160)] },
  '4': { width: 0.6, parts: [line([0.44, 1], [0.44, 0], [0, 0.68], [0.6, 0.68])] },
  '5': {
    width: 0.6,
    parts: [line([0.54, 0], [0.08, 0], [0.093, 0.428]), arc(0.29, 0.68, 0.32, 232, 500)],
  },
  '6': { width: 0.6, parts: [circle(0.3, 0.7, 0.3), arc(0.7, 0.7, 0.7, 180, 250)] },
  '7': { width: 0.6, parts: [line([0, 0], [0.6, 0], [0.2, 1])] },
  '8': { width: 0.6, parts: [circle(0.3, 0.23, 0.23), circle(0.3, 0.73, 0.27)] },
  '9': { width: 0.6, parts: [circle(0.3, 0.3, 0.3), arc(-0.1, 0.3, 0.7, 0, 70)] },
  ',': { width: 0.1, parts: [dot(0.08, 0.94), line([0.1, 0.94], [0.0, 1.16])] },
  '.': { width: 0.1, parts: [dot(0.05, 0.94)] },
  '%': {
    width: 0.72,
    parts: [circle(0.15, 0.17, 0.15), circle(0.57, 0.83, 0.15), line([0.64, 0], [0.08, 1])],
  },
  x: { width: 0.5, parts: [line([0, 0.38], [0.5, 1]), line([0.5, 0.38], [0, 1])] },
  A: { width: 0.66, parts: [line([0, 1], [0.33, 0], [0.66, 1]), line([0.11, 0.67], [0.55, 0.67])] },
  C: {
    width: 0.62,
    parts: [
      arc(0.31, 0.31, 0.31, 180, 325),
      line([0, 0.31], [0, 0.69]),
      arc(0.31, 0.69, 0.31, 35, 180),
    ],
  },
  D: {
    width: 0.62,
    parts: [
      line([0.26, 0], [0, 0], [0, 1], [0.26, 1]),
      arc(0.26, 0.36, 0.36, 270, 360),
      line([0.62, 0.36], [0.62, 0.64]),
      arc(0.26, 0.64, 0.36, 0, 90),
    ],
  },
  E: {
    width: 0.52,
    parts: [line([0.52, 0], [0, 0], [0, 1], [0.52, 1]), line([0, 0.5], [0.44, 0.5])],
  },
  G: {
    width: 0.62,
    parts: [
      arc(0.31, 0.31, 0.31, 180, 325),
      line([0, 0.31], [0, 0.69]),
      arc(0.31, 0.69, 0.31, 0, 180),
      line([0.62, 0.69], [0.62, 0.52], [0.36, 0.52]),
    ],
  },
  I: { width: 0, parts: [line([0, 0], [0, 1])] },
  K: {
    width: 0.56,
    parts: [line([0, 0], [0, 1]), line([0.56, 0], [0, 0.62]), line([0.2, 0.45], [0.58, 1])],
  },
  L: { width: 0.5, parts: [line([0, 0], [0, 1], [0.5, 1])] },
  M: { width: 0.76, parts: [line([0, 1], [0, 0], [0.38, 0.62], [0.76, 0], [0.76, 1])] },
  N: { width: 0.62, parts: [line([0, 1], [0, 0], [0.62, 1], [0.62, 0])] },
  O: {
    width: 0.7,
    parts: [
      arc(0.35, 0.35, 0.35, 180, 360),
      line([0.7, 0.35], [0.7, 0.65]),
      arc(0.35, 0.65, 0.35, 0, 180),
      line([0, 0.65], [0, 0.35]),
    ],
  },
  P: { width: 0.56, parts: P_BOWL },
  R: { width: 0.58, parts: [...P_BOWL, line([0.3, 0.54], [0.58, 1])] },
  S: { width: 0.56, parts: [arc(0.28, 0.25, 0.25, 340, 90), arc(0.28, 0.75, 0.25, -90, 160)] },
  Y: { width: 0.62, parts: [line([0, 0], [0.31, 0.52], [0.62, 0]), line([0.31, 0.52], [0.31, 1])] },
};

/** The characters this font can draw (a space is also accepted in text). */
export const GLYPH_CHARS: string = Object.keys(GLYPHS).join('');

function glyph(char: string): Glyph {
  const result = GLYPHS[char];
  if (!result) throw new Error(`No glyph for ${JSON.stringify(char)}`);
  return result;
}

export function glyphWidth(char: string): number {
  return glyph(char).width;
}

export interface TextShape {
  readonly shape: Sdf;
  /** Width of the centre lines in pixels (the ink is wider by the pen width). */
  readonly width: number;
}

export interface TextOptions {
  /** Cap height in pixels. */
  height: number;
  /** Pen width in pixels. */
  pen: number;
  /** Gap between the ink of neighbouring glyphs, in pixels. */
  gap: number;
  /** Position of the start of the first glyph's centre lines and of the cap top. */
  x: number;
  y: number;
  /** Every digit occupies a cell this many cap heights wide (centred in it). */
  digitCell?: number;
}

/** The width of `text` laid out with {@link textShape}, in pixels. */
export function textWidth(text: string, options: Omit<TextOptions, 'x' | 'y'>): number {
  let width = 0;
  [...text].forEach((char, i) => {
    if (i > 0) width += options.gap + options.pen;
    width += cellWidth(char, options) * options.height;
  });
  return width;
}

function cellWidth(char: string, options: Omit<TextOptions, 'x' | 'y'>): number {
  if (char === ' ') return 0.4;
  const w = glyph(char).width;
  return options.digitCell !== undefined && char >= '0' && char <= '9'
    ? Math.max(w, options.digitCell)
    : w;
}

/** Builds the shape of a line of text. */
export function textShape(text: string, options: TextOptions): TextShape {
  const { height: h, pen } = options;
  const lines: Polyline[] = [];
  const dots: Sdf[] = [];
  let x = options.x;
  [...text].forEach((char, i) => {
    if (i > 0) x += options.gap + pen;
    const cell = cellWidth(char, options) * h;
    if (char !== ' ') {
      const g = glyph(char);
      const ox = x + (cell - g.width * h) / 2;
      const oy = options.y;
      for (const part of g.parts) {
        if (part.kind === 'line') {
          lines.push(part.points.map(([px, py]) => [ox + px * h, oy + py * h] as const));
        } else if (part.kind === 'arc') {
          const rad = Math.PI / 180;
          lines.push(
            arcPoints(ox + part.cx * h, oy + part.cy * h, part.r * h, part.a0 * rad, part.a1 * rad),
          );
        } else {
          dots.push(disc(ox + part.x * h, oy + part.y * h, pen * part.scale));
        }
      }
    }
    x += cell;
  });
  const shapes: Sdf[] = [...dots];
  if (lines.length > 0) shapes.push(strokes(lines, pen));
  return { shape: shapes.length === 1 ? shapes[0]! : union(...shapes), width: x - options.x };
}
