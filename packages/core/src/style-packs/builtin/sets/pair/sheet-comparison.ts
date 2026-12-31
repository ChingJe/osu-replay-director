/** The comparison of Riso: the two inks over each other in the middle, and a ticket for each pp. */

import { onChip } from '../../shared.ts';
import type { StyleNode } from '../../../types.ts';
import type { SetTokens } from '../token-types.ts';
import type { PairSheets } from '../variant-token-types.ts';
import { fittedRow } from '../vertical/geometry.ts';
import { GAP_TEXT, PP_ONLY, SCORED, SIDES, figureText, leads, unitAfter } from './compare-vars.ts';
import type { Side } from './compare-vars.ts';
import { centredOn, rowOf } from './geometry.ts';
import type { PairShape } from './geometry.ts';
import { EDGE, EDGE_WIDTH, edgeOf } from './parts.ts';
import type { Rect, LiveRect } from './parts.ts';
import { ACCENT, PAPER, INK, inkOf, fill, sheet, words, QUIET } from './sheet-paper.ts';

const WIDE = {
  /** The frames, px of the box: the paper round each window, `border` wide. */
  frame: { x: { left: 12, right: 958 }, y: 2, width: 926, height: 692, border: 8 },
  slip: { x: 12, y: 12 },
  run: { centre: 948, core: 250, least: 12, reach: 560, y: 715, height: 52, slip: 3 },
  gap: { y: 758, size: 40 },
  ticket: { x: { left: 592, right: 984 }, y: 790, width: 320, height: 124, stub: 30, slip: 8 },
  hole: { width: 7, height: 4, every: 14, inset: 5 },
  figure: { size: 74, unit: 29.6, gap: 6, room: 296, baseline: 74.3 },
} as const;

/** The paper round a window: its four sides, and a dark edge where it meets the picture. */
function frame(shape: PairSheets, side: Side): StyleNode[] {
  const { x, y, width, height, border } = WIDE.frame;
  const left = x[side];
  const inner = {
    x: left + border,
    y: y + border,
    width: width - 2 * border,
    height: height - 2 * border,
  };
  const dx = side === 'left' ? -WIDE.slip.x : WIDE.slip.x;
  const part = (name: string, rect: Rect): StyleNode => fill(`${side}-${name}`, rect, PAPER);
  return [
    // Under the ink, so that the edge shows where no ink is slipped against the paper.
    edgeOf(`${side}-frame`, { x: left, y, width, height }),
    fill(
      `${side}-slip-side`,
      {
        x: side === 'left' ? left + dx : left + width,
        y: y + WIDE.slip.y,
        width: WIDE.slip.x,
        height,
      },
      inkOf(side, shape),
    ),
    fill(
      `${side}-slip-foot`,
      {
        x: left + dx,
        y: y + height,
        width: width,
        height: WIDE.slip.y,
      },
      inkOf(side, shape),
    ),
    part('head', { x: left, y, width, height: border }),
    part('foot', { x: left, y: inner.y + inner.height, width, height: border }),
    part('before', { x: left, y: inner.y, width: border, height: inner.height }),
    part('after', { x: inner.x + inner.width, y: inner.y, width: border, height: inner.height }),
    {
      type: 'rect',
      id: `${side}-window-edge`,
      ...inner,
      stroke: { width: EDGE_WIDTH, colour: EDGE, align: 'inside' },
      outlineEdge: { auto: true },
    },
  ];
}

/** Both inks on the same place of a piece of paper: the second is printed over the first. */
const overprint = (
  id: string,
  rect: Readonly<Record<string, number | string>>,
  shape: PairSheets,
): StyleNode[] => [
  fill(`${id}-paper`, rect, PAPER),
  fill(`${id}-under`, rect, ACCENT),
  { ...fill(`${id}-over`, rect, shape.secondInk), blend: 'multiply' },
];

const LEVEL =
  "var(--leader) == 'none' and var(--leftFigure) != null and var(--rightFigure) != null";

function ticket(tokens: SetTokens, shape: PairSheets, side: Side): StyleNode[] {
  const { x, y, width, height, stub, slip } = WIDE.ticket;
  const { hole, figure } = WIDE;
  const box = { x: x[side], y, width, height };
  const ink = inkOf(side, shape);
  const holes = Math.ceil((width - hole.inset - 8) / hole.every);
  return [
    ...sheet(`${side}-ticket`, box, ink, side === 'left' ? -slip : slip, slip),
    fill(`${side}-stub`, { x: box.x, y: y + height - stub, width, height: stub }, ink),
    ...Array.from({ length: holes }, (_, i) =>
      fill(
        `${side}-hole-${i}`,
        {
          x: box.x + hole.inset + i * hole.every,
          y: y + height - stub - 2,
          width: hole.width,
          height: hole.height,
        },
        INK,
      ),
    ),
    fittedRow({
      id: `${side}-line`,
      fitId: `${side}-fit`,
      x: box.x,
      y,
      width,
      height,
      room: figure.room,
      gap: figure.gap,
      align: 'center',
      keeps: '50%',
      children: [
        words(tokens, {
          id: `${side}-pp`,
          text: figureText(side),
          y: figure.baseline,
          size: figure.size,
          colour: INK,
        }),
        {
          ...words(tokens, {
            id: `${side}-unit`,
            text: tokens.units.pp,
            y: figure.baseline,
            size: figure.unit,
            colour: QUIET,
          }),
          visible: PP_ONLY,
        },
      ],
    }),
  ];
}

function besideEachOther(tokens: SetTokens, shape: PairSheets): StyleNode[] {
  const { run, gap } = WIDE;
  const start = run.centre - run.core / 2;
  const end = run.centre + run.core / 2;
  const long = (side: Side): string => `${run.least} + var(--${side}Run) * ${run.reach}`;
  return [
    ...SIDES.flatMap((side) => frame(shape, side)),
    fill(
      'left-run',
      {
        x: `${start} - (${long('left')})`,
        y: run.y - run.slip,
        width: long('left'),
        height: run.height,
      },
      ACCENT,
    ),
    fill(
      'right-run',
      { x: end, y: run.y + run.slip, width: long('right'), height: run.height },
      shape.secondInk,
    ),
    ...overprint(
      'core',
      { x: start, y: run.y - run.slip, width: run.core, height: run.height + 2 * run.slip },
      shape,
    ),
    {
      ...onChip(
        words(tokens, {
          id: 'gap',
          text: `${GAP_TEXT}${unitAfter(` ${tokens.units.pp}`)}`,
          x: run.centre,
          y: gap.y,
          align: 'center',
          size: gap.size,
          colour: PAPER,
        }),
      ),
      maxWidth: run.core - 20,
      visible: "var(--leader) != 'none'",
    },
    {
      ...onChip(
        words(tokens, {
          id: 'level',
          text: '=',
          x: run.centre,
          y: gap.y,
          align: 'center',
          size: gap.size,
          colour: PAPER,
        }),
      ),
      visible: LEVEL,
    },
    ...SIDES.flatMap((side) => ticket(tokens, shape, side)),
  ];
}

/* One over the other: a strip of paper across the picture, the two inks printed along it, and a
   ticket above and below. */

const TALL = {
  width: 1080,
  height: 140,
  /** The middle of the strip, px of the box. */
  middle: 65.7,
  strip: { height: 24, line: 4 },
  run: { least: 340, reach: 340, height: 16, lift: 13, drop: 3 },
  core: { width: 340, height: 6 },
  ticket: { y: { left: 0.7, right: 80.7 }, width: 310, height: 50, slip: 8, end: 16 },
  /** A score has no unit and more digits: its tickets are wider. */
  scoreWidth: 390,
  hole: { width: 4, height: 6, every: 11, inset: 3 },
  figure: { size: 40, unit: 28, gap: 6, apart: 12, pad: 26 },
  difference: { pad: 10, height: 40, size: 28 },
} as const;

/** The width of a ticket of two plays one over the other. */
const TICKET_WIDTH = `(${SCORED} ? ${TALL.scoreWidth} : ${TALL.ticket.width})`;

/** The holes along which a stub of the ticket tears off. */
function holes(side: Side, box: LiveRect): StyleNode[] {
  const { end } = TALL.ticket;
  const { width, height, every, inset } = TALL.hole;
  const count = Math.ceil((box.height - inset - 4) / every);
  return [`${box.x} + ${end}`, `${box.x} + ${box.width} - ${end}`].flatMap((at, which) =>
    Array.from({ length: count }, (_, i) =>
      fill(
        `${side}-hole-${which}-${i}`,
        { x: `${at} - ${width / 2}`, y: box.y + inset + i * every, width, height },
        INK,
      ),
    ),
  );
}

/** The difference in the leader's ticket, on both inks. */
function difference(tokens: SetTokens, shape: PairSheets, side: Side): StyleNode {
  const { pad, height, size } = TALL.difference;
  const whole = { width: '100%', height };
  return {
    type: 'group',
    id: `${side}-ahead`,
    visible: leads(side),
    y: (TALL.ticket.height - height) / 2,
    hug: true,
    height,
    padding: [0, pad, 0, pad],
    children: [
      { type: 'rect', id: `${side}-ahead-strut`, x: pad, width: 0, height },
      ...overprint(`${side}-ahead`, whole, shape),
      onChip(
        words(tokens, {
          id: `${side}-gap`,
          text: GAP_TEXT,
          x: pad,
          y: centredOn(height / 2, size),
          size,
          colour: PAPER,
        }),
      ),
    ],
  };
}

function flatTicket(tokens: SetTokens, shape: PairSheets, side: Side): StyleNode[] {
  const { y, height, slip, end } = TALL.ticket;
  const { figure } = TALL;
  const width = TICKET_WIDTH;
  const x = `${TALL.width / 2} - ${TICKET_WIDTH} / 2`;
  const box = { x, y: y[side], width, height };
  const ink = inkOf(side, shape);
  const baseline = centredOn(height / 2, figure.size);
  return [
    ...sheet(`${side}-ticket`, box, ink, side === 'left' ? -slip : slip, slip),
    fill(`${side}-tab-before`, { x, y: box.y, width: end, height }, ink),
    fill(`${side}-tab-after`, { x: `${x} + ${width} - ${end}`, y: box.y, width: end, height }, ink),
    ...holes(side, box),
    fittedRow({
      id: `${side}-line`,
      fitId: `${side}-fit`,
      x,
      y: box.y,
      width,
      height,
      room: `${width} - ${2 * figure.pad}`,
      gap: figure.apart,
      align: 'center',
      keeps: '50%',
      children: [
        rowOf(`${side}-figure`, height, figure.gap, [
          words(tokens, {
            id: `${side}-pp`,
            text: figureText(side),
            y: baseline,
            size: figure.size,
            colour: INK,
          }),
          {
            ...words(tokens, {
              id: `${side}-unit`,
              text: tokens.units.pp,
              y: baseline,
              size: figure.unit,
              colour: QUIET,
            }),
            visible: PP_ONLY,
          },
        ]),
        difference(tokens, shape, side),
      ],
    }),
  ];
}

function overEachOther(tokens: SetTokens, shape: PairSheets): StyleNode[] {
  const { width, middle, strip, run, core } = TALL;
  const long = (side: Side): string => `${run.least} + var(--${side}Run) * ${run.reach}`;
  const along = (side: Side, y: number): StyleNode =>
    fill(
      `${side}-run`,
      { x: `${width / 2} - (${long(side)}) / 2`, y, width: long(side), height: run.height },
      inkOf(side, shape),
    );
  return [
    fill('strip', { y: middle - strip.height / 2, width, height: strip.height }, PAPER),
    fill(
      'line-above',
      { y: middle - strip.height / 2 - strip.line + 1, width, height: strip.line },
      ACCENT,
    ),
    fill(
      'line-below',
      { y: middle + strip.height / 2 - 1, width, height: strip.line },
      shape.secondInk,
    ),
    along('left', middle - run.lift),
    along('right', middle - run.drop),
    ...overprint(
      'core',
      { x: (width - core.width) / 2, y: middle - run.drop, width: core.width, height: core.height },
      shape,
    ),
    ...SIDES.flatMap((side) => flatTicket(tokens, shape, side)),
  ];
}

export const sheetComparison = (
  tokens: SetTokens,
  shape: PairSheets,
  of: PairShape,
): StyleNode[] =>
  of === 'vertical' ? overEachOther(tokens, shape) : besideEachOther(tokens, shape);
