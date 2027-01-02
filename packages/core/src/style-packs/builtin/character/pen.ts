/** The pen a character holds, and a polygon placed where its points begin. */

import type { StyleNode } from '../../types.ts';
import { AREA_COLOUR } from './desk.ts';
import type { Point } from './projection.ts';
import { written } from './projection.ts';
import { line, shade } from './tones.ts';

const PEN = 'var(--pen)';

export interface PenLook {
  readonly length: number;
  readonly width: number;
  /** The width of the line round it. */
  readonly line: number;
}

export function placed(id: string, points: readonly Point[], fill: string): StyleNode {
  const left = Math.floor(Math.min(...points.map((p) => p[0])));
  const top = Math.floor(Math.min(...points.map((p) => p[1])));
  return { type: 'polygon', id, x: left, y: top, points: written(points, [left, top]), fill };
}

/** The pen with its tip at (`x`, `y`), nearly upright, leaning to the left. */
export function penNode(x: string, y: string, look: PenLook): StyleNode {
  const { width: w, length } = look;
  const h = w / 2;
  const r = h * 0.7;
  const body: Point[] = [
    [w * 1.5, h * 0.86],
    [w * 2.6, h],
    [length - r, h],
    [length - r * 0.3, h - r * 0.3],
    [length, h - r],
    [length, -h + r],
    [length - r * 0.3, -h + r * 0.3],
    [length - r, -h],
    [w * 2.6, -h],
    [w * 1.5, -h * 0.86],
  ];
  const nib: Point[] = [
    [0, 0],
    [w * 1.5, h * 0.86],
    [w * 1.5, -h * 0.86],
  ];
  const penLine = line(PEN);
  const penShade = shade(PEN, 0.26);
  const edged = (id: string, points: Point[]): StyleNode => ({
    ...placed(id, points, penLine),
    stroke: { width: look.line * 2, colour: penLine, join: 'round' },
  });
  return {
    type: 'group',
    id: 'pen',
    x,
    y,
    rotate: -102,
    origin: [0, 0],
    children: [
      edged('pen-edge', body),
      edged('pen-nib-edge', nib),
      placed('pen-body', body, PEN),
      placed(
        'pen-shade',
        [
          [w * 2.6, -h],
          [length - r, -h],
          [length - r, -h * 0.25],
          [w * 2.6, -h * 0.25],
        ],
        penShade,
      ),
      placed('pen-nib', nib, penShade),
      placed(
        'pen-point',
        [
          [0, 0],
          [w * 0.62, h * 0.36],
          [w * 0.62, -h * 0.36],
        ],
        `luma(${AREA_COLOUR}) < 0.18 ? mix(${PEN}, #ffffff, 0.82) : mix(${PEN}, #14121c, 0.9)`,
      ),
      placed(
        'pen-band',
        [
          [length * 0.82, -h],
          [length * 0.86, -h],
          [length * 0.86, h],
          [length * 0.82, h],
        ],
        penLine,
      ),
    ],
  };
}
