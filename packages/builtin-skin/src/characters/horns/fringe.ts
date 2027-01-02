/** The blades of hair over her forehead, parted right of the middle; each one is drawn over the last. */

import { between, curve, lerp } from '../drawing/points.ts';
import type { Point } from '../drawing/points.ts';
import { leaf, penLine } from '../drawing/lines.ts';
import { moved } from '../drawing/matrix.ts';
import { cutTo, fill, fillAll, group } from '../drawing/tree.ts';
import type { Drawing } from '../drawing/tree.ts';
import { onHead } from './head.ts';
import { HAIR, SKIN } from './tones.ts';

interface Blade {
  /** Longitude and degrees from the crown, as for `onHead`. */
  readonly root: Point;
  readonly tip: Point;
  /** In degrees of longitude. */
  readonly width: number;
  readonly bend: number;
  /** How long it keeps its width before the point. */
  readonly fullness: number;
}

const blade = (root: Point, tip: Point, width: number, bend: number, fullness = 2.2): Blade => ({
  root,
  tip,
  width,
  bend,
  fullness,
});

const BLADES: readonly Blade[] = [
  blade([66, 44], [74, 97], 15, 0),
  blade([-74, 44], [-76, 101], 17, 0),
  blade([8, 40], [3, 91], 17, 1),
  blade([24, 40], [25, 88], 13, 1),
  blade([44, 36], [41, 93], 18, 2),
  blade([60, 30], [67, 97], 28, -4),
  blade([-54, 34], [-65, 99], 24, 3, 2.1),
  blade([30, 24], [47, 90], 24, -9, 2.3),
  blade([-30, 26], [-46, 94], 25, 8),
  blade([0, 20], [-19, 98], 27, 13, 2),
  blade([16, 18], [8, 88], 16, 10, 2.1),
];

const STEPS = 26;

interface BladeShape {
  readonly left: Point[];
  readonly right: Point[];
  readonly middle: Point[];
  readonly outline: Point[];
}

function shapeOf({ root, tip, width, bend, fullness }: Blade): BladeShape {
  const at = (aside: number) =>
    Array.from({ length: STEPS + 1 }, (_, i): Point => {
      const t = i / STEPS;
      const narrowed = t < 0.42 ? 1 : 1 - ((t - 0.42) / 0.58) ** fullness;
      const bent = bend * Math.sin(t * Math.PI) - bend * 0.9 * t * t;
      const middle = lerp(root[0], tip[0], t * t * 0.6 + t * 0.4) + bent;
      return onHead(middle + aside * width * narrowed, lerp(root[1], tip[1], t));
    });
  const [left, right] = [at(-0.5), at(0.5)];
  return { left, right, middle: at(0), outline: [...left, ...[...right].reverse()] };
}

/** The lower edge of the hair at the back of the forehead, from right to left. */
const LOWER_EDGE: readonly Point[] = Array.from({ length: 25 }, (_, i) => onHead(-86 + i * 7, 76));

/** What of the fringe lies under `under`, drawn before it: the shadow it throws on those below. */
const shadowOn = (under: readonly Point[][], { left, right }: BladeShape): Drawing => {
  const low = Math.round(STEPS * 0.4);
  const thrown = fill([...left.slice(low), ...right.slice(low).reverse()], HAIR.deep);
  return group([group([thrown], { move: moved(7, 9), opacity: 0.55 })], { inside: under });
};

/** The dark side of a blade, hard-edged, from about its middle to its tip. */
function darkSide({ left, right }: BladeShape, random: () => number): Point[] {
  const from = Math.round(STEPS * (0.32 + random() * 0.1));
  const edge = right.slice(from);
  const inner = edge.map((point, k) => {
    const t = k / (STEPS - from);
    const reach = 0.52 * Math.sin((Math.min(1, t * 1.7) * Math.PI) / 2) + 0.05 * Math.sin(k * 1.3);
    return between(point, left[from + k]!, reach);
  });
  return [...edge, ...inner.reverse()];
}

/** The sheen on a broad blade: three slips of light that end at uneven heights. */
function sheen(shape: BladeShape, width: number, random: () => number): Drawing[] {
  const SLIPS = [
    { aside: 0.3, from: 0.3, to: 0.5, width: 15 },
    { aside: 0.52, from: 0.34, to: 0.47, width: 9 },
    { aside: 0.12, from: 0.33, to: 0.43, width: 7 },
  ];
  return SLIPS.flatMap((slip) => {
    const first = Math.round(STEPS * (slip.from + random() * 0.03));
    const last = Math.floor(STEPS * (slip.to + random() * 0.05));
    const along: Point[] = [];
    for (let i = first; i <= last; i++) {
      along.push(between(shape.left[i]!, shape.right[i]!, slip.aside));
    }
    if (along.length < 3) return [];
    const light = fill(leaf(along, slip.width * (width / 20), 0.45), HAIR.light);
    return [group([light], { opacity: 0.92 })];
  });
}

function edges({ left, right }: BladeShape, random: () => number): Drawing[] {
  const look = { start: 0.6, end: 0.12, startTip: 0, endTip: 0.35 };
  const from = (edge: Point[], share: number) => curve(edge.slice(Math.round(STEPS * share)), 5);
  const [leftFrom, rightFrom] = [0.14 + random() * 0.24, 0.2 + random() * 0.24];
  return [
    fill(penLine(from(left, leftFrom), 5, look), HAIR.line),
    fill(penLine(from(right, rightFrom), 5.6, look), HAIR.line),
  ];
}

function innerHair({ left, middle }: BladeShape, random: () => number): Drawing {
  const first = Math.round(STEPS * 0.5);
  const last = Math.round(STEPS * (0.82 + random() * 0.1));
  const along = middle.slice(first, last).map((point, k) => between(point, left[first + k]!, 0.35));
  const look = { start: 0.5, end: 0.5, startTip: 0, endTip: 0 };
  return fill(penLine(curve(along, 5), 3, look), HAIR.line);
}

/** The blades over `cap`, and the outlines of all that hair together. */
export function fringe(
  cap: Point[],
  random: () => number,
): { readonly drawing: Drawing[]; readonly outlines: Point[][] } {
  const drawing: Drawing[] = [];
  const outlines = [cap];
  for (const each of BLADES) {
    const shape = shapeOf(each);
    drawing.push(shadowOn([...outlines], shape));
    const inside: Drawing[] = [
      fill(shape.outline, HAIR.base),
      fill(darkSide(shape, random), HAIR.shade),
    ];
    if (each.width > 14 && each.tip[0] < 62) inside.push(...sheen(shape, each.width, random));
    drawing.push(cutTo(shape.outline, inside), ...edges(shape, random));
    if (each.width > 17) drawing.push(innerHair(shape, random));
    outlines.push(shape.outline);
  }
  return { drawing, outlines };
}

/** The fringe as one shape, for the shadow it throws on the face. */
export const fringeShadow = (): Drawing =>
  fillAll(
    [...BLADES.map((each) => shapeOf(each).outline), [...LOWER_EDGE, [960, 560], [430, 560]]],
    SKIN.deep,
  );

export { LOWER_EDGE };
