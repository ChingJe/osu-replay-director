import type { StyleNode } from '../../../types.ts';
import { cornerMarks } from '../../shared.ts';
import { setText } from '../tokens.ts';
import type { SetTokens } from '../token-types.ts';
import type { PairBrackets } from '../variant-token-types.ts';
import { fittedRow, onBaseline } from '../vertical/geometry.ts';
import { GAP_TEXT, PP_ONLY, SIDES, figureText, leads, unitAfter } from './compare-vars.ts';
import type { Side } from './compare-vars.ts';
import { centredOn } from './geometry.ts';
import type { PairShape } from './geometry.ts';
import { EDGE_WIDTH } from './parts.ts';

export const COMPARISON_BOXES = {
  horizontal: { x: 24, y: 148, width: 1872, height: 864 },
  vertical: { x: 0, y: 668, width: 1080, height: 592 },
} as const;

export const INK = 'theme.text';
export const MUTED = 'theme.muted';
export const ACCENT = 'theme.accent';
/** Between the letters, `em`: of names, and of everything else. */
export const SPACING = { name: '0.1em', text: '0.06em' } as const;

interface Words {
  readonly id: string;
  readonly text: string;
  readonly x?: number | string;
  readonly y: number | string;
  readonly size: number;
  readonly weight?: number;
  readonly colour?: string;
}

/** A writing in spaced capitals. */
export const words = (tokens: SetTokens, spec: Words): StyleNode => ({
  ...onBaseline(setText(tokens, { weight: tokens.numberWeight, ...spec })),
  uppercase: 'theme.uppercase',
  letterSpacing: SPACING.text,
});

/** A group of its own `width` by `height` with a mark at each of the `sides` it is given. */
export const marks = (
  id: string,
  at: { x?: number; y?: number; width: number; height: number },
  mark: { length: number; stroke: number; colour: string },
  sides: 'left' | 'right' | 'both' = 'both',
): StyleNode => ({
  type: 'group',
  id,
  ...at,
  children: cornerMarks({ width: at.width, height: at.height, ...mark }, id).filter(
    (node) =>
      sides === 'both' ||
      String(node.id).endsWith(`-${sides}-h`) ||
      String(node.id).endsWith(`-${sides}-v`),
  ),
});

export const rect = (
  id: string,
  x: number | string,
  y: number | string,
  width: number | string,
  height: number | string,
  fill: string,
): StyleNode => ({ type: 'rect', id, x, y, width, height, fill });

/** A round number of px, so that a place keeps the two decimals it is written with. */
const px = (value: number): number => Math.round(value * 100) / 100;

/** -1 to 1: how far towards the left or upper play, or the other one, the difference stands. */
const swingOf = (share: string): string => `(${leads('left')} ? -1 : 1) * ${share}`;

const SWING = swingOf('var(--lead)');

export interface Scale {
  /** How far the leader leads, 0 to 1, where it is not the whole of it yet. */
  readonly share?: string;
  readonly id: string;
  /** Zero, px of the box. */
  readonly x: number;
  readonly y: number;
  /** From zero to an end. */
  readonly reach: number;
  /** Which way the ticks and the pointer stand: up from a level scale, rightwards of a standing one. */
  readonly towards: 'up' | 'rightwards';
  readonly pointer: { readonly near: number; readonly far: number; readonly half: number };
  readonly ticks: string;
}

const TICKS = { each: 20, every: 5, zero: 26, major: 17, minor: 9 } as const;

/** Zero in the middle of a ruled scale, and a hollow pointer that stands at the difference. */
export function scale(spec: Scale): StyleNode[] {
  const { id, x, y, reach, towards, pointer, share = 'var(--lead)' } = spec;
  const level = towards === 'up';
  const across = (from: number, length: number, at: number, thick: number) =>
    level
      ? { x: px(x + at - thick / 2), y: px(y - from - length), width: thick, height: length }
      : {
          x: px(x + from),
          y: px(y + at - thick / 2),
          width: length,
          height: thick,
        };
  const tick = (index: number): StyleNode => {
    const length = index === 0 ? TICKS.zero : index % TICKS.every === 0 ? TICKS.major : TICKS.minor;
    return {
      type: 'rect',
      id: `${id}-tick-${index + TICKS.each}`,
      ...across(0, length, (index * reach) / TICKS.each, 2),
      fill: index === 0 ? INK : spec.ticks,
    };
  };
  const along = (part: string) => `${reach} * ${part}`;
  const lead = `var(--leader) == 'none' ? 0 : ${swingOf(share)}`;
  const bar = level
    ? rect(`${id}-reach`, `${x} + min(0, ${along(`(${lead})`)})`, y - 3, along(share), 6, ACCENT)
    : rect(`${id}-reach`, x - 3, `${y} + min(0, ${along(`(${lead})`)})`, 6, along(share), ACCENT);
  const { near, far, half } = pointer;
  const points: readonly (readonly [number, number])[] = level
    ? [
        [0, -near],
        [-half, -far],
        [half, -far],
      ]
    : [
        [near, 0],
        [far, -half],
        [far, half],
      ];
  return [
    rect(
      `${id}-rule`,
      level ? x - reach : x - 1,
      level ? y - 1 : y - reach,
      level ? 2 * reach : 2,
      level ? 2 : 2 * reach,
      spec.ticks,
    ),
    ...Array.from({ length: 2 * TICKS.each + 1 }, (_, i) => tick(i - TICKS.each)),
    bar,
    {
      type: 'polygon',
      id: `${id}-pointer`,
      x: level ? `${x} + ${along(`(${lead})`)}` : x,
      y: level ? y : `${y} + ${along(`(${lead})`)}`,
      points,
      stroke: { width: 3, colour: `var(--leader) == 'none' ? ${INK} : ${ACCENT}` },
    },
  ];
}

interface Figure {
  readonly size: number;
  readonly unit: number;
  readonly room: number;
  readonly gap: number;
}

/** The pp of a side and its unit, in the accent for the play ahead. */
function ppRow(
  tokens: SetTokens,
  side: Side,
  figure: Figure,
  at: { x: number; middle: number; align?: 'center' | 'end' },
): StyleNode {
  const height = Math.round(figure.size * 1.25);
  const baseline = centredOn(height / 2, figure.size);
  const word = (id: string, text: string, size: number, colour: string): StyleNode => ({
    ...words(tokens, { id, text, y: baseline, size, colour }),
    letterSpacing: '0em',
  });
  return fittedRow({
    id: `${side}-line`,
    fitId: `${side}-fit`,
    x: at.x,
    y: px(at.middle - height / 2),
    width: figure.room,
    height,
    room: figure.room,
    gap: figure.gap,
    ...(at.align === undefined ? {} : { align: at.align }),
    keeps: '50%',
    children: [
      word(`${side}-pp`, figureText(side), figure.size, `${leads(side)} ? ${ACCENT} : ${INK}`),
      { ...word(`${side}-unit`, tokens.units.pp, figure.unit, MUTED), visible: PP_ONLY },
    ],
  });
}

const gapWords = (
  tokens: SetTokens,
  spec: { x: number | string; y: number; size: number },
): StyleNode => ({
  ...words(tokens, {
    id: 'gap',
    text: `${GAP_TEXT}${unitAfter(` ${tokens.units.pp}`)}`,
    x: spec.x,
    y: centredOn(spec.y, spec.size),
    size: spec.size,
    colour: ACCENT,
  }),
  align: 'center',
  visible: "var(--leader) != 'none'",
});

const WIDE = {
  /** A playfield's brackets, px of the frame. */
  frame: { x: [30, 978], y: 154, width: 912, height: 684, length: 44, stroke: 3 },
  divider: { x: 960, width: 4, tick: { from: 164, every: 30, count: 23, length: 16 } },
  scale: { x: 960, y: 990, reach: 540, pointer: { near: 30, far: 58, half: 17 } },
  figure: { size: 84, unit: 30, room: 360, gap: 10, x: { left: 30, right: 1530 }, middle: 948 },
  gap: { y: 890, size: 44, between: [570, 1350] },
} as const;

function besideEachOther(tokens: SetTokens, shape: PairBrackets): StyleNode[] {
  const { x: left, y: top } = COMPARISON_BOXES.horizontal;
  const { frame, divider, figure, gap } = WIDE;
  const dim = `alpha(${ACCENT}, ${shape.dim})`;
  const mark = { length: frame.length, stroke: frame.stroke, colour: ACCENT };
  const centre = divider.x - left;
  const [from, to] = gap.between;
  return [
    ...SIDES.map((side, i) =>
      marks(
        `${side}-frame`,
        {
          x: px(frame.x[i]! - left - frame.stroke / 2),
          y: px(frame.y - top - frame.stroke / 2),
          width: frame.width + frame.stroke,
          height: frame.height + frame.stroke,
        },
        mark,
      ),
    ),
    rect('divider', centre - divider.width / 2, frame.y - top, divider.width, frame.height, ACCENT),
    ...Array.from({ length: divider.tick.count }, (_, i) =>
      rect(
        `divider-tick-${i}`,
        centre - divider.tick.length / 2,
        px(divider.tick.from + i * divider.tick.every - top - 1.5),
        divider.tick.length,
        3,
        ACCENT,
      ),
    ),
    ...scale({
      ...WIDE.scale,
      id: 'scale',
      x: WIDE.scale.x - left,
      y: WIDE.scale.y - top,
      towards: 'up',
      ticks: dim,
    }),
    ...SIDES.map((side) =>
      ppRow(tokens, side, figure, {
        x: figure.x[side] - left,
        middle: figure.middle - top,
        ...(side === 'right' ? { align: 'end' as const } : {}),
      }),
    ),
    gapWords(tokens, {
      x: `max(${from - left}, min(${to - left}, ${centre} + ${WIDE.scale.reach} * ${SWING}))`,
      y: gap.y - top,
      size: gap.size,
    }),
  ];
}

const TALL = {
  /** Between the playfields, px of the frame. */
  middle: 964.7,
  line: { height: 4, ends: [390, 690], tick: { every: 30, from: 20, length: 12, width: 3 } },
  gap: { width: 272, height: 38, length: 12, stroke: 3, size: 34 },
  /** Left of the playfields, clear of what a platform cuts off the side of the picture. */
  scale: { x: 98, reach: 280, pointer: { near: 14, far: 32, half: 11 } },
  figure: { size: 46, unit: 28, room: 236, gap: 10, middle: { left: -48, right: 43 } },
} as const;

/** A ruled line across the picture that is zero, and a scale left of the playfields. */
function overEachOther(tokens: SetTokens, shape: PairBrackets): StyleNode[] {
  const { width, y: top } = COMPARISON_BOXES.vertical;
  const { line, gap, figure } = TALL;
  const middle = px(TALL.middle - top);
  const { every, from, length } = line.tick;
  const half = (id: string, start: number, end: number): StyleNode[] => [
    // Over and under it alone: the line runs to the sides of the picture.
    {
      ...rect(
        `${id}-edge`,
        start,
        px(middle - line.height / 2 - EDGE_WIDTH),
        end - start,
        line.height + 2 * EDGE_WIDTH,
        shape.edgeColour,
      ),
      outlineEdge: { auto: true },
    },
    rect(id, start, px(middle - line.height / 2), end - start, line.height, ACCENT),
    ...Array.from({ length: Math.ceil((end - start - from - 10) / every) }, (_, i) =>
      rect(
        `${id}-tick-${i}`,
        start + from + i * every - line.tick.width / 2,
        px(middle - line.height / 2 - length),
        line.tick.width,
        length,
        ACCENT,
      ),
    ),
  ];
  return [
    ...half('line-before', 0, line.ends[0]),
    ...half('line-after', line.ends[1], width),
    marks(
      'gap-frame',
      {
        x: (width - gap.width) / 2,
        y: px(middle - gap.height / 2),
        width: gap.width,
        height: gap.height,
      },
      { length: gap.length, stroke: gap.stroke, colour: ACCENT },
    ),
    gapWords(tokens, { x: width / 2, y: middle, size: gap.size }),
    ...scale({ ...TALL.scale, id: 'scale', y: middle, towards: 'rightwards', ticks: MUTED }),
    ...SIDES.map((side) =>
      ppRow(tokens, side, figure, {
        x: (width - figure.room) / 2,
        middle: middle + figure.middle[side],
        align: 'center',
      }),
    ),
  ];
}

export const bracketComparison = (
  tokens: SetTokens,
  shape: PairBrackets,
  of: PairShape,
): StyleNode[] =>
  of === 'vertical' ? overEachOther(tokens, shape) : besideEachOther(tokens, shape);
