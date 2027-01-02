/** One lock of hair: a band with its shadow along one side, its outline and the hairs in it. */

import { between, lerp, smoothstep } from '../drawing/points.ts';
import type { Point } from '../drawing/points.ts';
import { penLine, ribbon } from '../drawing/lines.ts';
import type { Ribbon } from '../drawing/lines.ts';
import { cutTo, fill } from '../drawing/tree.ts';
import type { Drawing, Shape } from '../drawing/tree.ts';
import type { HairTones } from './tones.ts';

/** A lock's width along it: from `root` of it, widest at `widest`, to a point. */
export const lockWidth =
  (width: number, root: number, widest: number, fullness: number) =>
  (t: number): number =>
    width *
    (t < widest
      ? lerp(root, 1, smoothstep(t / widest))
      : Math.max(0, 1 - ((t - widest) / (1 - widest)) ** (1 / fullness)));

export interface LockLook {
  /** The side its shadow is on, as one sees it from its root. */
  readonly shaded: 'left' | 'right';
  readonly line: number;
  readonly shade?: number;
  /** The share of it that is dark at the root, under the hair above. */
  readonly root?: number;
  /** Hairs drawn in it: from the middle (0) to a side (-1 or 1), from and to a share of it. */
  readonly hairs?: readonly (readonly [aside: number, from: number, to: number])[];
}

const ENDS = { start: 0.3, end: 0.12, startTip: 0.15, endTip: 0.5 } as const;

function shadow(band: Ribbon, { shaded, shade = 0.45 }: LockLook): Point[] {
  const edge = band[shaded];
  const first = band.middle[0]!;
  const inner = edge.map((point, i) => {
    const t = i / (edge.length - 1);
    const deep = 2 * shade * Math.sin(Math.min(1, t * 1.25) * Math.PI) ** 0.6;
    const uneven = 0.85 + 0.15 * Math.sin(t * 9 + first[0]);
    return between(point, band.middle[i]!, deep * uneven);
  });
  return [...edge, ...inner.reverse()];
}

function hair(band: Ribbon, [aside, from, to]: readonly [number, number, number]): Point[] {
  const edge = aside > 0 ? band.right : band.left;
  const count = band.middle.length;
  return band.middle
    .map((point, i) => between(point, edge[i]!, Math.abs(aside)))
    .slice(Math.floor(count * from), Math.floor(count * to));
}

export function lock(
  along: readonly Point[],
  width: (t: number) => number,
  tones: HairTones,
  look: LockLook,
): Drawing[] {
  const band = ribbon(along, width);
  const from = band.middle[0]!;
  const inside: Shape[] = [fill(band.outline, tones.base)];
  if (look.root !== undefined) {
    const to = band.middle[Math.floor(band.middle.length * look.root)]!;
    const stops = [
      { at: 0, tone: tones.deep, alpha: 0.85 },
      { at: 1, tone: tones.deep, alpha: 0 },
    ];
    inside.push(fill(band.outline, { from, to, stops }));
  }
  inside.push(fill(shadow(band, look), tones.shade));
  return [
    cutTo(band.outline, inside),
    fill(penLine(band.left, look.line, ENDS), tones.line),
    fill(penLine(band.right, look.line * 1.15, ENDS), tones.line),
    ...(look.hairs ?? []).map((each) =>
      fill(
        penLine(hair(band, each), look.line * 0.75, {
          start: 0.5,
          end: 0.4,
          startTip: 0,
          endTip: 0,
        }),
        tones.line,
      ),
    ),
  ];
}
