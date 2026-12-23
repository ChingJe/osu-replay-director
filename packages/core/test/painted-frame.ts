/** The colours a frame comes out in at a point, for the checks of what stands out from what. */
import { IDENTITY, compose, own } from '../src/style-folders/frame-affine.ts';
import type { Map2 } from '../src/style-folders/frame-affine.ts';
import type { FrameNode, Paint, TextFrame } from '../src/style-packs/run/frame-types.ts';
import { ALIGN_SHARE } from '../src/style-packs/run/text-lines.ts';
import type { Colour } from '../src/style-packs/run/values.ts';

export type Rgb = readonly [number, number, number];
type Point = readonly [number, number];
type Leaf = Exclude<FrameNode, { type: 'group' }>;

export interface Painted {
  readonly node: Leaf;
  readonly opacity: number;
  /** From the node's own coordinates into the frame's. */
  readonly map: Map2;
  /** The groups that cut it. */
  readonly clips: readonly {
    readonly map: Map2;
    readonly width: number;
    readonly height: number;
  }[];
}

export function paintedOf(
  nodes: readonly FrameNode[],
  outer: Pick<Painted, 'opacity' | 'map' | 'clips'> = { opacity: 1, map: IDENTITY, clips: [] },
): Painted[] {
  return nodes.flatMap((node) => {
    const map = compose(outer.map, own(node));
    const opacity = outer.opacity * node.opacity;
    if (node.type !== 'group') return [{ node, opacity, map, clips: outer.clips }];
    const clip = { map, width: node.width, height: node.height };
    const clips = node.clip ? [...outer.clips, clip] : outer.clips;
    return paintedOf(node.children, { opacity, map, clips });
  });
}

export const toFrame = ({ a, b, c, d, e, f }: Map2, [x, y]: Point): Point => [
  a * x + c * y + e,
  b * x + d * y + f,
];

function toOwn({ a, b, c, d, e, f }: Map2, [x, y]: Point): Point {
  const by = a * d - b * c;
  return [(d * (x - e) - c * (y - f)) / by, (a * (y - f) - b * (x - e)) / by];
}

const inBox = ([x, y]: Point, width: number, height: number, by = 0): boolean =>
  x >= by && y >= by && x <= width - by && y <= height - by;

const inEllipse = ([x, y]: Point, width: number, height: number, by = 0): boolean =>
  ((x - width / 2) / (width / 2 - by)) ** 2 + ((y - height / 2) / (height / 2 - by)) ** 2 <= 1;

export const pointsOf = (flat: readonly number[]): Point[] =>
  Array.from({ length: flat.length / 2 }, (_, at) => [flat[2 * at]!, flat[2 * at + 1]!]);

function inPolygon([x, y]: Point, corners: readonly Point[]): boolean {
  let inside = false;
  for (const [at, [x1, y1]] of corners.entries()) {
    const [x0, y0] = corners.at(at - 1)!;
    if (y0 > y !== y1 > y && x < ((x1 - x0) * (y - y0)) / (y1 - y0) + x0) inside = !inside;
  }
  return inside;
}

function nearLine([x, y]: Point, line: readonly Point[], reach: number): boolean {
  return line.slice(1).some(([x1, y1], at) => {
    const [x0, y0] = line[at]!;
    const [dx, dy] = [x1 - x0, y1 - y0];
    const along = ((x - x0) * dx + (y - y0) * dy) / (dx * dx + dy * dy || 1);
    const share = Math.min(1, Math.max(0, along));
    return Math.hypot(x - x0 - share * dx, y - y0 - share * dy) <= reach;
  });
}

/** What a shape paints at `point` of its own: its line over its fill. */
function paintsAt(node: Leaf, point: Point): Paint[] {
  if (node.type === 'text' || node.type === 'image') return [];
  const { width, height, fill, stroke } = node;
  const paints: Paint[] = [];
  if (node.type === 'polygon') {
    const corners = pointsOf(node.points);
    if (fill !== null && inPolygon(point, corners)) paints.push(fill);
    const line = node.closed ? [...corners, corners[0]!] : corners;
    if (stroke !== null && nearLine(point, line, stroke.width / 2)) paints.push(stroke.colour);
    return paints;
  }
  const inside = node.type === 'rect' ? inBox : inEllipse;
  if (!inside(point, width, height)) return paints;
  if (fill !== null) paints.push(fill);
  if (stroke !== null && !inside(point, width, height, stroke.width)) paints.push(stroke.colour);
  return paints;
}

/** A gradient counts as the mean of its stops. */
function plain(paint: Paint): Colour {
  if (paint.kind === 'colour') return paint;
  const colours = paint.stops.map((stop) => stop.colour);
  const mean = (of: 'r' | 'g' | 'b' | 'a'): number =>
    colours.reduce((sum, colour) => sum + colour[of], 0) / colours.length;
  return { kind: 'colour', r: mean('r'), g: mean('g'), b: mean('b'), a: mean('a') };
}

export function over(under: Rgb, paint: Paint, opacity: number, multiply = false): Rgb {
  const { r, g, b, a } = plain(paint);
  const alpha = a * opacity;
  const mixed = [r, g, b].map((channel, at) => {
    const own = multiply ? (channel * under[at]!) / 255 : channel;
    return own * alpha + under[at]! * (1 - alpha);
  });
  return mixed as unknown as Rgb;
}

/** Whether the shape `painted` paints anything at `point` of the frame. */
export function covers({ node, map, clips }: Painted, point: Point): boolean {
  if (clips.some((clip) => !inBox(toOwn(clip.map, point), clip.width, clip.height))) return false;
  return paintsAt(node, toOwn(map, point)).length > 0;
}

/** The colour `shapes` over `background` have at `point`; the texts are left out. */
export function colourAt(shapes: readonly Painted[], background: Rgb, point: Point): Rgb {
  let colour = background;
  for (const painted of shapes) {
    if (!covers(painted, point)) continue;
    for (const paint of paintsAt(painted.node, toOwn(painted.map, point)))
      colour = over(colour, paint, painted.opacity, painted.node.blend === 'multiply');
  }
  return colour;
}

export function contrast(one: Rgb, other: Rgb): number {
  const [low, high] = [one, other]
    .map((colour) => {
      const [r, g, b] = colour.map((channel) => {
        const share = channel / 255;
        return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b! + 0.05;
    })
    .sort((a, b) => a - b);
  return high! / low!;
}

/** Points over the width of a text, from a little under its capitals' tops to its baseline. */
export function textPoints(text: TextFrame): Point[] {
  const { textWidth, ascent, descent, align, valign } = text;
  const left = -textWidth * ALIGN_SHARE[align];
  const baseline = { top: ascent, middle: (ascent - descent) / 2, baseline: 0, bottom: -descent };
  const steps = [0.05, 0.25, 0.5, 0.75, 0.95];
  return steps.flatMap((share) =>
    [0.1, 0.35, 0.6].map((up): Point => [left + share * textWidth, baseline[valign] - up * ascent]),
  );
}
