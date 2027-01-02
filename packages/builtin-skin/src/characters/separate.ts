/**
 * Takes a drawing apart into pictures laid one over the other, each of one channel (white, to be
 * tinted) or of the fixed colours, that give the drawing back whatever the tints are.
 */

import { paint } from './drawing/canvas.ts';
import type { Drawing, Tone } from './drawing/tree.ts';

export interface Size {
  readonly width: number;
  readonly height: number;
  /** Pixels a unit of the drawing. */
  readonly scale: number;
}

/** The name of the channel that stands for every fixed colour together. */
export const FIXED = 'fixed';

/** The share of every channel at each pixel, and the alpha; the fixed colours are premultiplied. */
export interface Shares {
  readonly size: Size;
  readonly of: ReadonlyMap<string, Float32Array>;
  readonly fixed: Colour;
  readonly alpha: Float32Array;
}

export type Colour = readonly [red: Float32Array, green: Float32Array, blue: Float32Array];

/** One picture: straight colour (null: white) and alpha, 0 to 1 each. */
export interface Layer {
  readonly colour: Colour | null;
  readonly alpha: Float32Array;
}

const channelOf = (hex: string, at: number): number => parseInt(hex.slice(at, at + 2), 16) / 255;

export function sharesOf(
  drawing: readonly Drawing[],
  channels: readonly string[],
  size: Size,
): Shares {
  const count = channels.length + 4;
  const channelsOf = (tone: Tone): number[] => {
    const weights = new Array<number>(count).fill(0);
    for (const [name, share] of Object.entries(tone)) {
      if (name.startsWith('#')) {
        [1, 3, 5].forEach((at, i) => {
          weights[channels.length + i]! += channelOf(name, at) * share;
        });
        weights[channels.length + 3]! += share;
      } else {
        const index = channels.indexOf(name);
        if (index < 0) throw new Error(`The drawing has a tone of its own: ${name}`);
        weights[index]! += share;
      }
    }
    return weights;
  };
  const planes = paint(drawing, size, channelsOf, count);
  const [red, green, blue, fixed, alpha] = planes.slice(channels.length) as [
    Float32Array,
    Float32Array,
    Float32Array,
    Float32Array,
    Float32Array,
  ];
  return {
    size,
    of: new Map([...channels.map((name, i) => [name, planes[i]!] as const), [FIXED, fixed]]),
    fixed: [red, green, blue],
    alpha,
  };
}

/** `plane` seen only where `hole` (an alpha) is not. */
const without = (plane: Float32Array, hole: Float32Array): Float32Array =>
  plane.map((value, i) => value * (1 - hole[i]!));

/** `upper` laid over `lower`; both have the same channels. */
export function over(lower: Shares, upper: Shares): Shares {
  const laid = (below: Float32Array, above: Float32Array): Float32Array =>
    above.map((value, i) => value + below[i]! * (1 - upper.alpha[i]!));
  return {
    size: lower.size,
    of: new Map([...lower.of].map(([name, plane]) => [name, laid(plane, upper.of.get(name)!)])),
    fixed: lower.fixed.map((plane, i) => laid(plane, upper.fixed[i]!)) as unknown as Colour,
    alpha: laid(lower.alpha, upper.alpha),
  };
}

export const behind = (shares: Shares, hole: Float32Array): Shares => ({
  size: shares.size,
  of: new Map([...shares.of].map(([name, plane]) => [name, without(plane, hole)])),
  fixed: shares.fixed.map((plane) => without(plane, hole)) as unknown as Colour,
  alpha: without(shares.alpha, hole),
});

/** How far a layer is carried under the ones that cover it, in pixels. */
const CARRIED = 40;

/** Gives the pixels not `known` what their neighbours have, ring after ring. */
function carryUnder(alpha: Float32Array, known: Uint8Array, width: number): void {
  let edge: number[] = [];
  const beside = (i: number): number[] => {
    const x = i % width;
    const found = [i - width, i + width];
    if (x > 0) found.push(i - 1);
    if (x < width - 1) found.push(i + 1);
    return found.filter((each) => each >= 0 && each < alpha.length);
  };
  for (let i = 0; i < alpha.length; i++) {
    if (known[i] === 0 && beside(i).some((each) => known[each] === 1)) edge.push(i);
  }
  for (let ring = 0; ring < CARRIED && edge.length > 0; ring++) {
    const values = edge.map((i) => {
      const from = beside(i).filter((each) => known[each] === 1);
      return from.reduce((sum, each) => sum + alpha[each]!, 0) / from.length;
    });
    edge.forEach((i, k) => {
      alpha[i] = values[k]!;
      known[i] = 1;
    });
    edge = [...new Set(edge.flatMap(beside))].filter((i) => known[i] === 0);
  }
}

/** The alphas of layers in the order of `names`, the lowest first, that show `shares` together. */
export function layersOf(shares: Shares, names: readonly string[]): Map<string, Layer> {
  const covered = new Float32Array(shares.alpha.length);
  const layers = new Map<string, Layer>();
  for (const name of [...names].reverse()) {
    const share = shares.of.get(name)!;
    const alpha = new Float32Array(share.length);
    const known = new Uint8Array(share.length);
    for (let i = 0; i < share.length; i++) {
      const open = 1 - covered[i]!;
      if (open > 0.03) {
        alpha[i] = Math.min(1, share[i]! / open);
        known[i] = 1;
      }
      covered[i] = Math.min(1, covered[i]! + share[i]!);
    }
    carryUnder(alpha, known, shares.size.width);
    layers.set(name, { colour: name === FIXED ? straight(shares.fixed, share) : null, alpha });
  }
  return layers;
}

const straight = (colour: Colour, alpha: Float32Array): Colour =>
  colour.map((plane) =>
    plane.map((value, i) => (alpha[i]! > 1e-4 ? Math.min(1, value / alpha[i]!) : 0)),
  ) as unknown as Colour;

/** The fixed colours of `shares` as one picture. */
export const fixedLayer = ({ fixed, alpha }: Shares): Layer => ({
  colour: straight(fixed, alpha),
  alpha,
});

export function pixelsOf({ colour, alpha }: Layer): Uint8Array {
  const pixels = new Uint8Array(alpha.length * 4);
  for (let i = 0; i < alpha.length; i++) {
    const value = Math.round(Math.min(1, alpha[i]!) * 255);
    if (value === 0) continue;
    for (let c = 0; c < 3; c++) {
      pixels[i * 4 + c] = colour === null ? 255 : Math.round(colour[c]![i]! * 255);
    }
    pixels[i * 4 + 3] = value;
  }
  return pixels;
}
