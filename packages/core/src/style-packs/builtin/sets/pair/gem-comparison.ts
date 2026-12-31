/** A cut stone on the line between two plays: the half of the play ahead is lit and grows. */

import { onChip } from '../../shared.ts';
import type { StyleNode } from '../../../types.ts';
import { cutPlate } from '../../cut-draw.ts';
import { faceTone, gemInk } from '../../gem-draw.ts';
import { setText } from '../tokens.ts';
import type { SetTokens } from '../token-types.ts';
import type { PairGems } from '../variant-token-types.ts';
import { fittedRow, onBaseline } from '../vertical/geometry.ts';
import { GAP_TEXT, PP_ONLY, SCORED, SIDES, figureText, leads, lit } from './compare-vars.ts';
import type { Side } from './compare-vars.ts';
import { centredOn, rowOf } from './geometry.ts';
import type { PairShape } from './geometry.ts';
import { huggingPlate } from './gem-plates.ts';

export const COMPARISON_BOXES = {
  horizontal: { x: 440, y: 142, width: 1040, height: 922 },
  vertical: { x: 0, y: 896, width: 1080, height: 138 },
} as const;

export const WEIGHT = 700;
export const INK = 'theme.text';
export const MUTED = 'theme.muted';
export const SURFACE = 'theme.surface';
const ACCENT = 'theme.accent';

interface Words {
  readonly id: string;
  readonly text: string;
  readonly x?: number | string;
  readonly y: number | string;
  readonly size: number | string;
  readonly colour?: string;
}

/** A writing on a plate or a stone; the plates are the surface, a lit stone says so (`onChip`). */
export const words = (tokens: SetTokens, spec: Words): StyleNode =>
  onBaseline(setText(tokens, { weight: WEIGHT, ...spec }));

const polygon = (
  id: string,
  points: (number | string)[][],
  fill: string,
  more: Record<string, unknown> = {},
): StyleNode => ({ type: 'polygon', id, points, fill, ...more });

const line = (width: number, colour: string) => ({ width, colour, join: 'miter' as const });

/** A thin frame round the stone, on the picture: a dark edge shows on either side of it. */
function setting(shape: PairGems, points: (number | string)[][]): StyleNode[] {
  const frame = (id: string, width: number, colour: string): StyleNode => ({
    type: 'polygon',
    id,
    points,
    stroke: line(width, colour),
  });
  return [
    { ...frame('setting-edge', 4.5, 'theme.surfaceSolid'), outlineEdge: { auto: true } },
    frame('setting', 1.5, shape.light),
  ];
}

interface Figure {
  readonly size: number | string;
  /** Where its words are written in the row, px. */
  readonly y: number | string;
  readonly unit: number;
  readonly height: number;
}

/** The figures of a row as high as `height`, `pp` px for the pp and `score` px for a score. */
function sized(
  pp: number,
  score: number,
  { unit, height }: { readonly unit: number; readonly height: number },
): Figure {
  const at = (size: number): number => centredOn(height / 2, size);
  const either = (one: number, other: number): number | string =>
    one === other ? one : `${SCORED} ? ${one} : ${other}`;
  return { size: either(score, pp), y: either(at(score), at(pp)), unit, height };
}

/** The figure of a side and, for the pp, its unit. */
function sum(tokens: SetTokens, side: Side, figure: Figure): StyleNode {
  const stone = `var(--${side}Lit) > 0.5`;
  const onStone = (colour: string): string => `${stone} ? ${gemInk(ACCENT)} : ${colour}`;
  const { y } = figure;
  return rowOf(`${side}-sum`, figure.height, 8, [
    onChip(
      words(tokens, {
        id: `${side}-pp`,
        text: figureText(side),
        y,
        size: figure.size,
        colour: onStone(INK),
      }),
      stone,
    ),
    {
      ...onChip(
        words(tokens, {
          id: `${side}-unit`,
          text: tokens.units.pp,
          y,
          size: figure.unit,
          colour: onStone(MUTED),
        }),
        stone,
      ),
      visible: PP_ONLY,
    },
  ]);
}

const difference = (
  tokens: SetTokens,
  shape: PairGems,
  side: Side,
  chip: { height: number; cut: number; pad: number; size: number; y: number; line?: string },
): StyleNode =>
  huggingPlate(`${side}-chip`, {
    height: chip.height,
    cut: chip.cut,
    pad: chip.pad,
    fill: SURFACE,
    ...(chip.line === undefined ? {} : { line: chip.line }),
    visible: leads(side),
    opacity: `var(--${side}Lit)`,
    y: chip.y,
    children: [
      words(tokens, {
        id: `${side}-gap`,
        text: GAP_TEXT,
        y: centredOn(chip.height / 2, chip.size),
        size: chip.size,
        colour: shape.light,
      }),
    ],
  });

/** What is lit of a half: its table, its faces and the line along its edge. */
const litHalf = (side: Side, children: StyleNode[]): StyleNode => ({
  type: 'group',
  id: `${side}-lit-half`,
  visible: leads(side),
  opacity: `var(--${side}Lit)`,
  children,
});

const WIDE = {
  /** The dividing line, px of the frame. */
  divider: { x: 960, top: 146, bottom: 942, half: 7, tip: 18 },
  stone: { top: 950, bottom: 1054, gap: 3, tip: 26, line: 3, ridge: 16 },
  /** A half behind is `trail` long; one ahead by nothing that counts `least`, by a whole lead `most`. */
  length: { trail: 320, least: 390, most: 488 },
  /** A score has more digits: longer halves and a smaller figure. */
  score: { trail: 380, least: 470, size: 60 },
  /** How far in the faces of a lit end reach, and how much further as it grows. */
  reach: { base: 30, growth: 0.15, clear: 12 },
  room: { pad: 24, height: 80 },
  figure: { size: 72, unit: 32, height: 80 },
  chip: { height: 50, cut: 9, pad: 9, size: 34, y: 15 },
  level: { width: 76, height: 50, cut: 9 },
} as const;

/** The stone as high as a plate, parted by the dividing line into a left and a right half. */
function besideEachOther(tokens: SetTokens, shape: PairGems): StyleNode[] {
  const { x: left, y: top } = COMPARISON_BOXES.horizontal;
  const { divider, stone, room, level, figure } = WIDE;
  const middle = divider.x - left;
  const y0 = stone.top - top;
  const y1 = stone.bottom - top;
  const cy = (y0 + y1) / 2;
  /** The x that is `inward` px short of the outer point of a half. */
  const short = (side: Side, inward: number | string): string =>
    `${middle} ${side === 'left' ? '-' : '+'} (var(--${side}Len) - ${inward})`;
  const seam = (side: Side): number => middle + (side === 'left' ? -stone.gap : stone.gap);
  const half = (side: Side): StyleNode[] => {
    const points: (number | string)[][] = [
      [seam(side), y0],
      [short(side, stone.tip), y0],
      [short(side, 0), cy],
      [short(side, stone.tip), y1],
      [seam(side), y1],
    ];
    const reach = `var(--${side}Reach)`;
    const ridge = `(${reach} + ${stone.ridge})`;
    const outer = side === 'left' ? 'Left' : 'Right';
    const face = (name: string, corners: (number | string)[][], tone: string): StyleNode =>
      polygon(`${side}-face-${name}`, corners, tone);
    return [
      polygon(`${side}-stone`, points, SURFACE, { stroke: line(1.5, shape.outline) }),
      litHalf(side, [
        polygon(`${side}-table`, points, ACCENT),
        face(
          'upper',
          [
            [short(side, 0), cy],
            [short(side, stone.tip), y0],
            [short(side, reach), cy],
          ],
          faceTone(ACCENT, `upper${outer}`),
        ),
        face(
          'top',
          [
            [short(side, stone.tip), y0],
            [short(side, ridge), y0],
            [short(side, reach), cy],
          ],
          faceTone(ACCENT, 'top'),
        ),
        face(
          'lower',
          [
            [short(side, 0), cy],
            [short(side, reach), cy],
            [short(side, stone.tip), y1],
          ],
          faceTone(ACCENT, `lower${outer}`),
        ),
        face(
          'bottom',
          [
            [short(side, stone.tip), y1],
            [short(side, reach), cy],
            [short(side, ridge), y1],
          ],
          faceTone(ACCENT, 'bottom'),
        ),
        polygon(
          `${side}-lit-line`,
          [
            [short(side, stone.tip), y0],
            [seam(side), y0],
            [seam(side), y0 + stone.line],
            [short(side, stone.tip), y0 + stone.line],
          ],
          shape.light,
        ),
      ]),
    ];
  };
  const figures = (side: Side): StyleNode => {
    const faces = `(${leads(side)} ? var(--${side}Reach) + ${WIDE.reach.clear} : ${stone.tip})`;
    const free = `var(--${side}Len) - ${faces} - ${stone.gap + room.pad}`;
    const centre = `${middle} ${side === 'left' ? '-' : '+'} (var(--${side}Len) - ${faces} + ${stone.gap}) / 2`;
    return fittedRow({
      id: `${side}-line`,
      fitId: `${side}-fit`,
      x: `${centre} - (${free}) / 2`,
      y: cy - room.height / 2,
      width: free,
      height: room.height,
      room: free,
      gap: 14,
      align: 'center',
      keeps: '50%',
      children: [
        sum(tokens, side, sized(figure.size, WIDE.score.size, figure)),
        difference(tokens, shape, side, { ...WIDE.chip, line: shape.outline }),
      ],
    });
  };
  const x = divider.x - left;
  const [from, to] = [divider.top - top, divider.bottom - top];
  return [
    polygon(
      'divider',
      [
        [x, from],
        [x + divider.half, from + divider.tip],
        [x + divider.half, to - divider.tip],
        [x, to],
        [x - divider.half, to - divider.tip],
        [x - divider.half, from + divider.tip],
      ],
      shape.light,
      { stroke: line(2, shape.outline) },
    ),
    ...setting(shape, [
      [`${middle} - var(--leftLen) - 8`, cy],
      [short('left', stone.tip - 3), y0 - 6],
      [short('right', stone.tip - 3), y0 - 6],
      [`${middle} + var(--rightLen) + 8`, cy],
      [short('right', stone.tip - 3), y1 + 6],
      [short('left', stone.tip - 3), y1 + 6],
    ]),
    ...SIDES.flatMap(half),
    ...SIDES.map(figures),
    {
      type: 'group',
      id: 'even',
      visible:
        "var(--leader) == 'none' and var(--leftFigure) != null and var(--rightFigure) != null",
      x: x - level.width / 2,
      y: cy - level.height / 2,
      children: [
        cutPlate('level-plate', {
          width: level.width,
          height: level.height,
          cut: level.cut,
          fill: SURFACE,
          line: shape.outline,
        }),
        {
          ...words(tokens, {
            id: 'level',
            text: '=',
            x: level.width / 2,
            y: centredOn(level.height / 2, WIDE.chip.size),
            size: WIDE.chip.size,
            colour: shape.light,
          }),
          align: 'center',
        },
      ],
    },
  ];
}

const TALL = {
  /** Between the playfields, px of the frame. */
  middle: 964.7,
  stone: { high: 58, gap: 3, tip: 28, line: 3, ridge: 16 },
  /** A half behind is `least` wide, one ahead by a whole lead `most`. */
  width: { least: 340, most: 660 },
  /** `least` for a score, which has more digits. */
  scoreLeast: 440,
  reach: { base: 50, growth: 0.35 },
  /** The lines to the sides of the picture, and their distance from the stone. */
  ray: { half: 4, point: 10, core: 3, clear: 14, inset: 0.75 },
  /** What the faces of the two ends take of the width of a half. */
  faces: 150,
  figure: { size: 42, unit: 28, height: 50 },
  chip: { height: 40, cut: 7, pad: 5, size: 28, y: 5 },
} as const;

/** How wide a half behind is. */
const LEAST_WIDE = `(${SCORED} ? ${TALL.scoreLeast} : ${TALL.width.least})`;

/** The stone on the line across the picture, parted into an upper and a lower half. */
function overEachOther(tokens: SetTokens, shape: PairGems): StyleNode[] {
  const { width, y: top } = COMPARISON_BOXES.vertical;
  const { stone, ray, figure } = TALL;
  const mid = Math.round((TALL.middle - top) * 100) / 100;
  const axis = width / 2;
  const widest = 'max(var(--leftWide), var(--rightWide))';
  const rays = (id: string, from: number | string, to: number | string): StyleNode[] => [
    polygon(
      id,
      [
        [from, mid],
        [`${from} + ${ray.point}`, mid - ray.half],
        [`${to} - ${ray.point}`, mid - ray.half],
        [to, mid],
        [`${to} - ${ray.point}`, mid + ray.half],
        [`${from} + ${ray.point}`, mid + ray.half],
      ],
      SURFACE,
      { stroke: line(1.5, shape.outline) },
    ),
    polygon(
      `${id}-core`,
      [
        [`${from} + ${ray.point}`, mid - ray.core / 2],
        [`${to} - ${ray.point}`, mid - ray.core / 2],
        [`${to} - ${ray.point}`, mid + ray.core / 2],
        [`${from} + ${ray.point}`, mid + ray.core / 2],
      ],
      shape.light,
    ),
  ];
  const upperEnd = (side: Side, at: number): string => `${axis} - var(--${side}Wide) / 2 + ${at}`;
  const lowerEnd = (side: Side, at: number): string => `${axis} + var(--${side}Wide) / 2 - ${at}`;
  const out = stone.high + 5;
  const half = (side: Side): StyleNode[] => {
    const up = side === 'left' ? -1 : 1;
    const near = mid + up * stone.gap;
    const far = mid + up * stone.high;
    const half = (near + far) / 2;
    const points: (number | string)[][] = [
      [upperEnd(side, 0), near],
      [upperEnd(side, stone.tip), far],
      [lowerEnd(side, stone.tip), far],
      [lowerEnd(side, 0), near],
    ];
    const reach = `(${TALL.reach.base} + (var(--${side}Wide) - ${LEAST_WIDE}) * ${TALL.reach.growth})`;
    const vertical = up < 0 ? 'upper' : 'lower';
    const [outward, inward] = up < 0 ? (['top', 'bottom'] as const) : (['bottom', 'top'] as const);
    const faces = (end: 'Left' | 'Right'): StyleNode[] => {
      const x = (at: number | string): string =>
        `${axis} ${end === 'Left' ? '-' : '+'} (var(--${side}Wide) / 2 - ${at})`;
      const face = (name: string, corners: (number | string)[][], tone: string): StyleNode =>
        polygon(`${side}-${end.toLowerCase()}-${name}`, corners, tone);
      const ridge = `(${reach} + ${stone.ridge})`;
      return [
        face(
          'end',
          [
            [x(0), near],
            [x(stone.tip), far],
            [x(reach), half],
          ],
          faceTone(ACCENT, `${vertical}${end}`),
        ),
        face(
          'far',
          [
            [x(stone.tip), far],
            [x(ridge), far],
            [x(reach), half],
          ],
          faceTone(ACCENT, outward),
        ),
        face(
          'near',
          [
            [x(0), near],
            [x(reach), half],
            [x(ridge), near],
          ],
          faceTone(ACCENT, inward),
        ),
      ];
    };
    const free = `var(--${side}Wide) - ${TALL.faces}`;
    return [
      polygon(`${side}-stone`, points, SURFACE, { stroke: line(1.5, shape.outline) }),
      litHalf(side, [
        polygon(`${side}-table`, points, ACCENT),
        ...faces('Left'),
        ...faces('Right'),
        polygon(
          `${side}-lit-line`,
          [
            [upperEnd(side, stone.tip), far],
            [lowerEnd(side, stone.tip), far],
            [lowerEnd(side, stone.tip), far - up * stone.line],
            [upperEnd(side, stone.tip), far - up * stone.line],
          ],
          shape.light,
        ),
      ]),
      fittedRow({
        id: `${side}-line`,
        fitId: `${side}-fit`,
        x: `${axis} - (${free}) / 2`,
        y: Math.round((half - figure.height / 2) * 100) / 100,
        width: free,
        height: figure.height,
        room: free,
        gap: 14,
        align: 'center',
        keeps: '50%',
        children: [
          sum(tokens, side, sized(figure.size, figure.size, figure)),
          difference(tokens, shape, side, TALL.chip),
        ],
      }),
    ];
  };
  return [
    ...rays('line-before', ray.inset, `(${axis} - ${widest} / 2 - ${ray.clear})`),
    ...rays('line-after', `(${axis} + ${widest} / 2 + ${ray.clear})`, width - ray.inset),
    ...setting(shape, [
      [upperEnd('left', stone.tip - 3), mid - out],
      [lowerEnd('left', stone.tip - 3), mid - out],
      [lowerEnd('left', -8), mid - stone.gap],
      [lowerEnd('right', -8), mid + stone.gap],
      [lowerEnd('right', stone.tip - 3), mid + out],
      [upperEnd('right', stone.tip - 3), mid + out],
      [upperEnd('right', -8), mid + stone.gap],
      [upperEnd('left', -8), mid - stone.gap],
    ]),
    ...SIDES.flatMap(half),
  ];
}

export function gemVars(shape: PairShape): Record<string, string> {
  return Object.fromEntries(
    SIDES.flatMap((side): [string, string][] => {
      const ahead = (by: string): string => `(${leads(side)} ? ${by} * var(--lead) : 0)`;
      if (shape === 'vertical') {
        const grows = `(${leads(side)} ? (${TALL.width.most} - ${LEAST_WIDE}) * var(--lead) : 0)`;
        return [
          [`${side}Lit`, lit(side)],
          [`${side}Wide`, `${LEAST_WIDE} + ${grows}`],
        ];
      }
      const { most } = WIDE.length;
      const trail = `(${SCORED} ? ${WIDE.score.trail} : ${WIDE.length.trail})`;
      const least = `(${SCORED} ? ${WIDE.score.least} : ${WIDE.length.least})`;
      const { base, growth } = WIDE.reach;
      return [
        [`${side}Lit`, lit(side)],
        [
          `${side}Len`,
          `${trail} + var(--${side}Lit) * (${least} - ${trail}) + ${ahead(`(${most} - ${least})`)}`,
        ],
        [`${side}Reach`, `${base} + max(0, var(--${side}Len) - ${trail}) * ${growth}`],
      ];
    }),
  );
}

export const gemComparison = (tokens: SetTokens, shape: PairGems, of: PairShape): StyleNode[] =>
  of === 'vertical' ? overEachOther(tokens, shape) : besideEachOther(tokens, shape);
