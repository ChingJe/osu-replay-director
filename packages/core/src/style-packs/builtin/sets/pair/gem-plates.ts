/** A plate with two cut corners that is as wide as what stands on it, cut from either side. */

import type { StyleNode } from '../../../types.ts';
import { CUT_STROKE } from '../../cut-draw.ts';

/** How much the pieces of a plate lie over each other, so that no seam shows between them, px. */
const OVERLAP = 1;

export interface GemPlate {
  readonly height: number;
  readonly cut: number;
  /** Between a cut end and what is on the plate, px. */
  readonly pad: number;
  readonly fill: string;
  /** The colour of the outline; none where left out. */
  readonly line?: string;
  /** Cut at the top right and bottom left, not at the top left and bottom right; or an expression. */
  readonly mirrored?: boolean | string;
  /** The accent triangle in the upper cut corner. */
  readonly mark?: true;
  readonly visible?: string;
  readonly opacity?: string;
  readonly y?: number;
  readonly children: readonly StyleNode[];
}

export function huggingPlate(id: string, plate: GemPlate): StyleNode {
  const { height, cut, fill, line, mirrored = false } = plate;
  const pick = (mirror: number, plain: number): number | string =>
    typeof mirrored === 'string'
      ? `(${mirrored}) ? ${mirror} : ${plain}`
      : mirrored
        ? mirror
        : plain;
  const inset = CUT_STROKE / 2;
  const stroked = (name: string, points: (number | string)[][]): StyleNode[] =>
    line === undefined
      ? []
      : [
          {
            type: 'polygon',
            id: name,
            points,
            close: 'none',
            stroke: { width: CUT_STROKE, colour: line, join: 'miter' },
          },
        ];
  const side = cut - 4;
  const mark = (name: string, points: number[][], when: string | boolean): StyleNode[] =>
    plate.mark !== true || when === false
      ? []
      : [
          {
            type: 'polygon',
            id: name,
            ...(typeof when === 'string' ? { visible: when } : {}),
            points,
            fill: 'theme.accent',
          },
        ];
  const end = (name: string, children: StyleNode[]): StyleNode => ({
    type: 'group',
    id: name,
    width: cut,
    height,
    children,
  });
  const not = typeof mirrored === 'string' ? `not (${mirrored})` : !mirrored;
  const left = end(`${id}-left`, [
    {
      type: 'polygon',
      id: `${id}-left-fill`,
      points: [
        [0, pick(0, cut)],
        [cut, 0],
        [cut, height],
        [0, pick(height - cut, height)],
      ],
      fill,
    },
    ...stroked(`${id}-left-line`, [
      [cut, inset],
      [inset, pick(inset, cut)],
      [inset, pick(height - cut, height - inset)],
      [cut, height - inset],
    ]),
    ...mark(
      `${id}-mark`,
      [
        [0, 0],
        [side, 0],
        [0, side],
      ],
      not,
    ),
  ]);
  const right = end(`${id}-right`, [
    {
      type: 'polygon',
      id: `${id}-right-fill`,
      points: [
        [0, 0],
        [cut, pick(cut, 0)],
        [cut, pick(height, height - cut)],
        [0, height],
      ],
      fill,
    },
    ...stroked(`${id}-right-line`, [
      [0, inset],
      [cut - inset, pick(cut, inset)],
      [cut - inset, pick(height - inset, height - cut)],
      [0, height - inset],
    ]),
    ...mark(
      `${id}-mark-end`,
      [
        [cut, 0],
        [cut - side, 0],
        [cut, side],
      ],
      mirrored,
    ),
  ]);
  const strip = (name: string, y: number, high: number, paint: string): StyleNode => ({
    type: 'rect',
    id: `${id}-${name}`,
    y,
    width: '100%',
    height: high,
    fill: paint,
  });
  return {
    type: 'group',
    id,
    ...(plate.visible === undefined ? {} : { visible: plate.visible }),
    ...(plate.opacity === undefined ? {} : { opacity: plate.opacity }),
    ...(plate.y === undefined ? {} : { y: plate.y }),
    hug: true,
    height,
    layout: { direction: 'row', gap: -OVERLAP },
    children: [
      left,
      {
        type: 'group',
        id: `${id}-body`,
        hug: true,
        height,
        padding: [0, plate.pad + OVERLAP, 0, plate.pad + OVERLAP],
        children: [
          strip('fill', 0, height, fill),
          // What is as wide as the body is left out of its size: this gives it the height.
          { type: 'rect', id: `${id}-rule`, x: 0, y: 0, width: 0, height },
          ...(line === undefined
            ? []
            : [
                strip('over', 0, CUT_STROKE, line),
                strip('under', height - CUT_STROKE, CUT_STROKE, line),
              ]),
          ...plate.children,
        ],
      },
      right,
    ],
  };
}
