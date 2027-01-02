/** Paints a drawing into planes: the share of every channel at each pixel, and the alpha. */

import { areaOf, coverageOf } from './coverage.ts';
import type { Area, Coverage } from './coverage.ts';
import { STILL, after, inverse, placeAt, scaleOf, scaled } from './matrix.ts';
import type { Matrix } from './matrix.ts';
import type { Point } from './points.ts';
import { isBlend } from './tree.ts';
import type { Blend, Drawing, Group, Paint, Shape, Tone } from './tree.ts';

/** How many deviations of a blur are worth drawing. */
const REACH = 3.2;

/** The channels of a tone, as numbers in the order of the planes. */
export type ChannelsOf = (tone: Tone) => readonly number[];

/** Premultiplied; the last plane is the alpha. */
export interface Planes extends Area {
  readonly planes: readonly Float32Array[];
}

const planesFor = (area: Area, count: number): Planes => ({
  ...area,
  planes: Array.from({ length: count }, () => new Float32Array(area.width * area.height)),
});

const placed = (rings: readonly (readonly Point[])[], move: Matrix): Point[][] =>
  rings.map((ring) => ring.map((point) => placeAt(move, point)));

interface Sample {
  readonly at: number;
  readonly channels: readonly number[];
  readonly alpha: number;
}

/** The place on a blend's stops (0 to 1, or beyond) of a point of the drawing. */
function shareOn(blend: Blend): (x: number, y: number) => number {
  if ('from' in blend) {
    const { from, to } = blend;
    const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
    const square = dx * dx + dy * dy || 1;
    return (x, y) => ((x - from[0]) * dx + (y - from[1]) * dy) / square;
  }
  const { centre, radii } = blend;
  return (x, y) => Math.hypot((x - centre[0]) / radii[0], (y - centre[1]) / radii[1]);
}

/** Writes the channels of `stops` at `share` into `into` and gives their alpha. */
function mixedAt(stops: readonly Sample[], share: number, into: number[]): number {
  let next = 0;
  while (next < stops.length && stops[next]!.at < share) next++;
  const a = stops[Math.max(0, next - 1)]!;
  const b = stops[Math.min(stops.length - 1, next)]!;
  const t = b.at > a.at ? Math.max(0, Math.min(1, (share - a.at) / (b.at - a.at))) : 0;
  for (let c = 0; c < into.length; c++) {
    into[c] = a.channels[c]! + (b.channels[c]! - a.channels[c]!) * t;
  }
  return a.alpha + (b.alpha - a.alpha) * t;
}

/** What the paint is at a pixel: its channels (written into `into`) and its alpha. */
function painter(
  paint: Paint,
  move: Matrix,
  channelsOf: ChannelsOf,
  into: number[],
): (x: number, y: number) => number {
  if (!isBlend(paint)) {
    channelsOf(paint).forEach((value, c) => {
      into[c] = value;
    });
    return () => 1;
  }
  const back = inverse(move);
  const share = shareOn(paint);
  const stops = paint.stops.map(({ at, tone, alpha }) => ({
    at,
    channels: channelsOf(tone),
    alpha: alpha ?? 1,
  }));
  return (x, y) => {
    const [u, v] = placeAt(back, [x + 0.5, y + 0.5]);
    return mixedAt(stops, share(u, v), into);
  };
}

const ringsIn = (children: readonly Drawing[], move: Matrix): Point[][] =>
  children.flatMap((child) =>
    child.kind === 'shape'
      ? placed(child.rings, move)
      : ringsIn(child.children, after(move, child.move ?? STILL)),
  );

/** How many pixels a blur spreads. */
const reachOf = (blur: number | undefined, move: Matrix): number =>
  blur === undefined ? 0 : Math.ceil(blur * scaleOf(move) * REACH);

class Painter {
  private readonly channelsOf: ChannelsOf;
  private readonly count: number;

  /** `count`: the channels and the alpha. */
  constructor(channelsOf: ChannelsOf, count: number) {
    this.channelsOf = channelsOf;
    this.count = count;
  }

  draw(drawing: Drawing, move: Matrix, onto: Planes): void {
    if (drawing.kind === 'shape') this.shape(drawing, move, onto);
    else this.group(drawing, after(move, drawing.move ?? STILL), onto);
  }

  private shape({ rings, paint }: Shape, move: Matrix, onto: Planes): void {
    const coverage = coverageOf(placed(rings, move), onto);
    if (coverage === null) return;
    const channels = new Array<number>(this.count - 1).fill(0);
    const paintAt = painter(paint, move, this.channelsOf, channels);
    const alphas = onto.planes[this.count - 1]!;
    for (let y = 0; y < coverage.height; y++) {
      const row = (coverage.top + y - onto.top) * onto.width + coverage.left - onto.left;
      for (let x = 0; x < coverage.width; x++) {
        const covered = coverage.covered[y * coverage.width + x]!;
        if (covered <= 0) continue;
        const alpha = covered * paintAt(coverage.left + x, coverage.top + y);
        if (alpha <= 0) continue;
        const i = row + x;
        for (let c = 0; c < channels.length; c++) {
          const plane = onto.planes[c]!;
          plane[i] = channels[c]! * alpha + plane[i]! * (1 - alpha);
        }
        alphas[i] = alpha + alphas[i]! * (1 - alpha);
      }
    }
  }

  private group(drawing: Group, move: Matrix, onto: Planes): void {
    const { children, inside, opacity = 1, blur } = drawing;
    if (inside === undefined && opacity === 1 && blur === undefined) {
      for (const child of children) this.draw(child, move, onto);
      return;
    }
    const mask = inside === undefined ? null : coverageOf(placed(inside, move), onto);
    const area =
      inside === undefined ? areaOf(ringsIn(children, move), onto, reachOf(blur, move)) : mask;
    if (area === null) return;
    const own = planesFor(area, this.count);
    for (const child of children) this.draw(child, move, own);
    const shown =
      blur === undefined
        ? own
        : { ...own, planes: own.planes.map((p) => blurred(p, own, blur * scaleOf(move))) };
    lay(shown, mask, opacity, onto);
  }
}

/** Lays `over` on `onto`, seen only as far as `mask` covers. */
function lay(over: Planes, mask: Coverage | null, opacity: number, onto: Planes): void {
  const alphas = over.planes.at(-1)!;
  for (let y = 0; y < over.height; y++) {
    const row = (over.top + y - onto.top) * onto.width + over.left - onto.left;
    for (let x = 0; x < over.width; x++) {
      const from = y * over.width + x;
      const seen = opacity * (mask === null ? 1 : mask.covered[from]!);
      if (alphas[from] === 0 || seen === 0) continue;
      const left = 1 - alphas[from]! * seen;
      onto.planes.forEach((plane, c) => {
        plane[row + x] = over.planes[c]![from]! * seen + plane[row + x]! * left;
      });
    }
  }
}

/** A plane blurred by a Gaussian of `deviation` pixels. */
export function blurred(plane: Float32Array, area: Area, deviation: number): Float32Array {
  const reach = Math.ceil(deviation * REACH);
  const weights = Array.from({ length: 2 * reach + 1 }, (_, i) =>
    Math.exp(-((i - reach) ** 2) / (2 * deviation ** 2)),
  );
  const sum = weights.reduce((a, b) => a + b, 0);
  const along = (from: Float32Array, step: number, length: number): Float32Array => {
    const into = new Float32Array(from.length);
    const lines = from.length / length;
    for (let line = 0; line < lines; line++) {
      const start = step === 1 ? line * length : line;
      for (let i = 0; i < length; i++) {
        const value = from[start + i * step]!;
        if (value === 0) continue;
        const first = Math.max(0, reach - i);
        const last = Math.min(2 * reach, length - 1 - i + reach);
        for (let k = first; k <= last; k++) {
          into[start + (i + k - reach) * step]! += (value * weights[k]!) / sum;
        }
      }
    }
    return into;
  };
  return along(along(plane, 1, area.width), area.width, area.height);
}

/** Paints `drawing`, `scale` pixels a unit, on an empty canvas with `count` channels. */
export function paint(
  drawing: readonly Drawing[],
  size: { readonly width: number; readonly height: number; readonly scale: number },
  channelsOf: ChannelsOf,
  count: number,
): readonly Float32Array[] {
  const onto = planesFor({ left: 0, top: 0, width: size.width, height: size.height }, count + 1);
  const painted = new Painter(channelsOf, count + 1);
  for (const each of drawing) painted.draw(each, scaled(size.scale), onto);
  return onto.planes;
}
