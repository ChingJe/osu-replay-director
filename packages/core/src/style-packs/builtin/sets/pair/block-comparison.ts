import type { StyleNode } from '../../../types.ts';
import { onChip } from '../../shared.ts';
import { setText } from '../tokens.ts';
import type { SetTokens } from '../token-types.ts';
import type { PairBlocks } from '../variant-token-types.ts';
import { fittedRow, onBaseline } from '../vertical/geometry.ts';
import {
  GAP_TEXT,
  PP_ONLY,
  SCORED,
  SIDES,
  figureText,
  leads,
  lit,
  onLit,
  unitAfter,
} from './compare-vars.ts';
import type { Side } from './compare-vars.ts';
import { centredOn, rowOf } from './geometry.ts';
import type { PairShape } from './geometry.ts';
import { EDGE, EDGE_WIDTH, cap, edgeOf, ruleAcross } from './parts.ts';

export const COMPARISON_BOXES = {
  horizontal: { x: 654, y: 130, width: 600, height: 934 },
  vertical: { x: 0, y: 898.2, width: 1080, height: 133 },
} as const;

export const SURFACE = 'theme.surface';
export const ACCENT = 'theme.accent';
export const WEIGHT = 900;

export interface Words {
  readonly id: string;
  readonly text: string;
  readonly x?: number | string;
  readonly y: number | string;
  readonly size: number | string;
  readonly weight?: number;
  readonly colour?: string;
  readonly spacing?: number;
}

/** A text in the capitals of the set, as high as they are. */
export function words(tokens: SetTokens, { weight, spacing, ...spec }: Words): StyleNode {
  return cap(
    onBaseline(
      setText(tokens, {
        ...spec,
        weight: weight ?? tokens.primaryWeight,
        uppercase: true,
        ...(spacing === undefined ? {} : { letterSpacing: `${spacing}em` }),
      }),
    ),
  );
}

export interface Cell {
  readonly id: string;
  readonly fill: string;
  readonly height: number;
  /** The room either side of the words; the words are written at this `x`. */
  readonly pad: number;
  readonly y?: number;
  readonly minWidth?: number;
  readonly visible?: string;
  /** A rule in the accent along its top. */
  readonly rule?: number;
}

/** A block as wide as its words need. */
export function cell(spec: Cell, content: readonly StyleNode[]): StyleNode {
  const { id, height, pad, minWidth, visible } = spec;
  const over = (part: string, high: number, fill: string): StyleNode => ({
    type: 'rect',
    id: `${id}-${part}`,
    width: '100%',
    height: high,
    fill,
  });
  return {
    type: 'group',
    id: `${id}-cell`,
    ...(spec.y === undefined ? {} : { y: spec.y }),
    ...(visible === undefined ? {} : { visible }),
    hug: true,
    padding: [0, pad, 0, pad],
    ...(minWidth === undefined ? {} : { minWidth, centerX: true }),
    children: [
      // What the block hugs is as high as this, whatever the words reach.
      { type: 'rect', id: `${id}-strut`, x: pad, width: 0, height },
      over('block', height, spec.fill),
      ...(spec.rule === undefined ? [] : [over('rule', spec.rule, ACCENT)]),
      ...content,
    ],
  };
}

/** Whether the block of `side` is filled with the accent enough to be a colour of its own. */
const filled = (side: Side): string => `var(--${side}Lit) >= 0.5`;

const WIDE = {
  divider: { x: 300, y: 1.5, width: 12, height: 768.5 },
  /** The blocks of pp: `tall` with no lead, more for the leader and less for the other at a whole one. */
  block: { x: { left: 0, right: 312 }, width: 288, tall: 104, gains: 40, gives: 22, rule: 5 },
  figure: { size: 84, unit: 0.42, least: 28, gap: 8, room: 250 },
  gap: { height: 50, over: 6, pad: 15, least: 140, size: 38, rule: 5 },
} as const;

interface FigureAt {
  readonly side: Side;
  readonly size: string;
  readonly unitSize: string;
  readonly baseline: string;
}

function ppWords(tokens: SetTokens, shape: PairBlocks, at: FigureAt): StyleNode[] {
  const { side, size, unitSize, baseline } = at;
  return [
    words(tokens, {
      id: `${side}-pp`,
      text: figureText(side),
      y: baseline,
      size,
      weight: WEIGHT,
      colour: onLit(side, shape.ink, 'theme.text'),
    }),
    {
      ...words(tokens, {
        id: `${side}-unit`,
        text: tokens.units.pp.trim(),
        y: baseline,
        size: unitSize,
        colour: onLit(side, shape.ink, ACCENT),
      }),
      visible: PP_ONLY,
    },
  ].map((node) => onChip(node, filled(side)));
}

function besideEachOther(tokens: SetTokens, shape: PairBlocks): StyleNode[] {
  const { divider, block, figure, gap } = WIDE;
  const { height } = COMPARISON_BOXES.horizontal;
  const blockOf = (side: Side): StyleNode => {
    const tall = `var(--${side}Tall)`;
    const size = `min(${figure.size}, (${tall} - 13.5) / 0.86)`;
    return {
      type: 'group',
      id: `${side}-column`,
      x: block.x[side],
      y: `${height} - ${tall}`,
      children: [
        { type: 'rect', id: `${side}-block`, width: block.width, height: tall, fill: SURFACE },
        {
          type: 'rect',
          id: `${side}-fill`,
          width: block.width,
          height: tall,
          fill: ACCENT,
          opacity: `var(--${side}Lit)`,
        },
        { type: 'rect', id: `${side}-top`, width: block.width, height: block.rule, fill: ACCENT },
        fittedRow({
          id: `${side}-line`,
          fitId: `${side}-fit`,
          width: block.width,
          height: block.tall + block.gains,
          room: figure.room,
          gap: figure.gap,
          align: 'center',
          keeps: '50%',
          children: ppWords(tokens, shape, {
            side,
            size,
            unitSize: `max(${figure.least}, ${figure.unit} * ${size})`,
            // The comma of a score hangs under the line: the figure stands a little higher.
            baseline: `${tall} / 2 + (${SCORED} ? -0.5 : 2.5) + 0.29 * ${size}`,
          }),
        }),
      ],
    };
  };
  const gapOf = (side: Side): StyleNode => ({
    type: 'group',
    id: `${side}-ahead`,
    visible: leads(side),
    x: block.x[side],
    y: `${height - block.tall - gap.height - gap.over} - ${block.gains} * var(--lead)`,
    width: block.width,
    height: gap.height,
    layout: { direction: 'row', gap: 0, ...(side === 'right' ? { align: 'end' } : {}) },
    children: [
      cell(
        {
          id: `${side}-ahead`,
          fill: SURFACE,
          height: gap.height,
          pad: gap.pad,
          minWidth: gap.least,
          rule: gap.rule,
        },
        [
          words(tokens, {
            id: `${side}-gap`,
            text: `${GAP_TEXT}${unitAfter(tokens.units.pp)}`,
            x: gap.pad,
            y: centredOn(gap.height / 2 + 1.5, gap.size),
            size: gap.size,
            colour: ACCENT,
          }),
        ],
      ),
    ],
  });
  return [
    edgeOf('divider', divider),
    { type: 'rect', id: 'divider', ...divider, fill: 'theme.text' },
    ...SIDES.map(blockOf),
    ...SIDES.map(gapOf),
  ];
}

const TALL = {
  width: 1080,
  /** The band between the plays, its two rules included. */
  height: 130,
  rule: 5,
  /** Each row with no lead, and what the leader takes of the other at a whole one. */
  row: 60,
  takes: 10,
  figure: { size: 54, share: 0.8, unit: 0.42, least: 28, gap: 8 },
  gap: { size: 34, lead: 26, room: 680 },
} as const;

function overEachOther(tokens: SetTokens, shape: PairBlocks): StyleNode[] {
  const { width, height, rule, figure, gap } = TALL;
  const rules = { fill: 'theme.text', edge: EDGE };
  const top: Readonly<Record<Side, string>> = {
    left: `${rule}`,
    right: `${rule} + var(--leftTall)`,
  };
  const rowFill = (side: Side): StyleNode => ({
    type: 'rect',
    id: `${side}-fill`,
    y: top[side],
    width,
    height: `var(--${side}Tall)`,
    fill: ACCENT,
    opacity: `var(--${side}Lit)`,
  });
  const lineOf = (side: Side): StyleNode => {
    const middle = `${top[side]} + var(--${side}Tall) / 2`;
    const size = `min(${figure.size}, var(--${side}Tall) * ${figure.share})`;
    const figures = ppWords(tokens, shape, {
      side,
      size,
      unitSize: `max(${figure.least}, ${figure.unit} * ${size})`,
      baseline: `${middle} + 0.355 * ${size}`,
    });
    return fittedRow({
      id: `${side}-line`,
      fitId: `${side}-fit`,
      width,
      height,
      room: gap.room,
      gap: gap.lead,
      align: 'center',
      keeps: '50%',
      children: [
        rowOf(`${side}-figure`, height, figure.gap, figures),
        {
          ...onChip(
            words(tokens, {
              id: `${side}-gap`,
              text: GAP_TEXT,
              y: `${middle} + ${centredOn(0, gap.size)}`,
              size: gap.size,
              colour: onLit(side, shape.ink, ACCENT),
            }),
            filled(side),
          ),
          visible: leads(side),
        },
      ],
    });
  };
  const over = ruleAcross('rule-top', { y: 0, width, height: rule }, rules);
  const under = ruleAcross('rule-bottom', { y: height - rule, width, height: rule }, rules);
  return [
    // The edges lie under the blocks, so that they show on the outer side of each rule alone.
    over.edge,
    under.edge,
    { type: 'rect', id: 'band', width, height, fill: SURFACE },
    ...SIDES.map(rowFill),
    over.rule,
    under.rule,
    ...SIDES.map(lineOf),
  ];
}

export function blockVars(shape: PairShape): Readonly<Record<string, string>> {
  const { tall, gains, gives } = WIDE.block;
  const { row, takes } = TALL;
  const trails = (side: Side): string => `var(--leader) != 'none' and not (${leads(side)})`;
  const heights =
    shape === 'horizontal'
      ? {
          leftTall: `${tall} + (${leads('left')} ? ${gains} : ${trails('left')} ? -${gives} : 0) * var(--lead)`,
          rightTall: `${tall} + (${leads('right')} ? ${gains} : ${trails('right')} ? -${gives} : 0) * var(--lead)`,
        }
      : {
          leftTall: `${row} + (${leads('left')} ? ${takes} : ${leads('right')} ? -${takes} : 0) * var(--lead)`,
          rightTall: `${2 * row} - var(--leftTall)`,
        };
  return { ...heights, leftLit: lit('left'), rightLit: lit('right') };
}

export function blockComparison(
  tokens: SetTokens,
  pair: PairBlocks,
  shape: PairShape,
): StyleNode[] {
  return [
    {
      type: 'group',
      id: 'plays',
      ...(shape === 'vertical' ? { y: EDGE_WIDTH } : {}),
      children: shape === 'vertical' ? overEachOther(tokens, pair) : besideEachOther(tokens, pair),
    },
  ];
}
