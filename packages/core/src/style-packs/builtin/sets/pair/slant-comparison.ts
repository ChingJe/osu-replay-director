/** The comparison of Arcade: a ring of notches, or the ring laid out straight, and the pp slabs. */

import { onChip } from '../../shared.ts';
import type { StyleNode } from '../../../types.ts';
import type { SetTokens } from '../token-types.ts';
import type { PairSlants } from '../variant-token-types.ts';
import { fittedRow } from '../vertical/geometry.ts';
import { GAP_TEXT, PP_ONLY, SCORED, SIDES, figureText, leads, lit, onLit } from './compare-vars.ts';
import type { Side } from './compare-vars.ts';
import { centredOn, rowOf } from './geometry.ts';
import type { PairShape } from './geometry.ts';
import { EDGE, edgeOf, ruleAcross, SMALLEST } from './parts.ts';
import type { LiveRect } from './parts.ts';
import { ACCENT, SURFACE, slab, words, leaning, slabbed } from './slant-slabs.ts';
import type { Words } from './slant-slabs.ts';

interface Notch {
  readonly side: Side;
  /** How many notches of its side light before it does. */
  readonly after: number;
}

const notchFill = (shape: PairSlants, { side, after }: Notch): string =>
  `${leads(side)} and var(--notches) > ${after} ? ${ACCENT} : ${shape.off}`;

const RING = { x: 454, y: 818, radius: 104, inner: 0.76, disc: 112, notches: 24, gap: 46 } as const;

/**
 * The `i`th of `count` leaning notches round a circle of `radius` whose middle is `centre` from
 * the left and the top: its corners, its side and how many of that side light before it.
 */
export function ringNotch(
  i: number,
  count: number,
  {
    radius,
    inner,
    centre,
  }: { readonly radius: number; readonly inner: number; readonly centre: number },
): Notch & { readonly points: [number, number][] } {
  const step = (2 * Math.PI) / count;
  const half = step * 0.34;
  const angle = (i + 0.5) * step - Math.PI / 2;
  const near = radius * inner;
  const point = (r: number, at: number): [number, number] => [
    Math.round((centre + r * Math.cos(at)) * 100) / 100,
    Math.round((centre + r * Math.sin(at)) * 100) / 100,
  ];
  return {
    side: i < count / 2 ? 'right' : 'left',
    after: i < count / 2 ? i : count - 1 - i,
    points: [
      point(near, angle - half - 0.07),
      point(radius, angle - half + 0.07),
      point(radius, angle + half + 0.07),
      point(near, angle + half - 0.07),
    ],
  };
}

/** The notches round a disc, from the top towards the side of the leader, at most half of it. */
function ring(tokens: SetTokens, shape: PairSlants): StyleNode[] {
  const { x, y, radius, disc, notches, gap } = RING;
  const inside = Math.floor(2 * radius * RING.inner);
  const scoreRoom = inside - 18;
  const notch = (i: number): StyleNode => {
    const { points, ...lights } = ringNotch(i, notches, {
      radius,
      inner: RING.inner,
      centre: disc,
    });
    return {
      type: 'polygon',
      id: `notch-${i}`,
      x: x - disc,
      y: y - disc,
      points,
      fill: notchFill(shape, lights),
    };
  };
  const written = (id: string, text: string, at: Omit<Words, 'id' | 'text'>): StyleNode => ({
    ...onChip(words(tokens, { id, text, ...at })),
    visible: "var(--leader) != 'none'",
    maxWidth: radius * 1.3,
  });
  return [
    {
      type: 'ellipse',
      id: 'disc',
      x: x - disc,
      y: y - disc,
      width: 2 * disc,
      height: 2 * disc,
      fill: `alpha(${EDGE}, 0.72)`,
    },
    ...Array.from({ length: notches }, (_, i) => notch(i)),
    {
      ...written('gap', GAP_TEXT, {
        x,
        y: centredOn(y - gap * 0.18, gap),
        size: gap,
        align: 'center',
        colour: ACCENT,
      }),
      // A score's gap shrinks evenly; one over a million needs the whole inside of the ring.
      maxWidth: `${SCORED} ? (var(--gap) < 1000000 ? ${scoreRoom} : ${inside}) : ${radius * 1.3}`,
      shrink: 'both',
    },
    written('gap-unit', `{${SCORED} ? 'score' : '${tokens.units.pp}'}`, {
      x,
      y: centredOn(y + gap * 0.68, SMALLEST),
      size: SMALLEST,
      align: 'center',
      colour: 'theme.muted',
    }),
  ];
}

interface Figure {
  readonly side: Side;
  readonly box: LiveRect;
  readonly size: number;
  readonly unit: number;
}

/** The pp of a side and its unit: dark once its slab is filled with the accent. */
function ppWords(tokens: SetTokens, shape: PairSlants, at: Figure, baseline: number): StyleNode[] {
  const { side, size, unit } = at;
  // Filled with the accent from half way on, a slab is a colour of its own to stand on.
  const filled = `var(--${side}Lit) >= 0.5`;
  return [
    onChip(
      words(tokens, {
        id: `${side}-pp`,
        text: figureText(side),
        y: baseline,
        size,
        colour: onLit(side, shape.ink, 'theme.text'),
      }),
      filled,
    ),
    {
      ...onChip(
        words(tokens, {
          id: `${side}-unit`,
          text: tokens.units.pp,
          y: baseline,
          size: unit,
          colour: onLit(side, shape.ink, 'theme.muted'),
        }),
        filled,
      ),
      visible: PP_ONLY,
    },
  ];
}

/** The slab of a pp, edged by its shadow in the accent and filled with it for the leader. */
const ppSlab = (tokens: SetTokens, side: Side, box: LiveRect, lean: number): StyleNode[] => [
  ...slab(tokens, `${side}-slab`, box, { lean, fill: SURFACE, shadow: ACCENT }),
  {
    ...leaning(tokens, `${side}-fill`, box, { lean, fill: ACCENT }),
    opacity: `var(--${side}Lit)`,
  },
];

const WIDE = {
  divider: { x: 449, y: 4, width: 10, height: 690 },
  /** The shadow of the divider: beside it, a little lower and a little wider. */
  behind: { x: 451, y: 10, width: 14, height: 690 },
  plate: { x: { left: 6, right: 582 }, y: 762, width: 320, height: 112, lean: 24.64 },
  figure: { size: 80, unit: 32, gap: 8, room: 254 },
} as const;

function besideEachOther(tokens: SetTokens, shape: PairSlants): StyleNode[] {
  const { divider, behind, plate, figure } = WIDE;
  const plateOf = (side: Side): StyleNode[] => {
    const box = { x: plate.x[side], y: plate.y, width: plate.width, height: plate.height };
    const at = { side, box, size: figure.size, unit: figure.unit };
    return [
      ...ppSlab(tokens, side, box, plate.lean),
      fittedRow({
        id: `${side}-line`,
        fitId: `${side}-fit`,
        x: box.x,
        y: box.y,
        width: box.width,
        height: box.height,
        room: figure.room,
        gap: figure.gap,
        align: 'center',
        keeps: '50%',
        children: ppWords(tokens, shape, at, centredOn(box.height / 2 + 1, figure.size)),
      }),
    ];
  };
  return [
    edgeOf('divider', divider),
    { type: 'rect', id: 'divider-shadow', ...behind, fill: EDGE },
    { type: 'rect', id: 'divider', ...divider, fill: ACCENT },
    ...ring(tokens, shape),
    ...SIDES.flatMap(plateOf),
  ];
}

const TALL = {
  width: 1080,
  height: 150,
  line: { y: 67.7, height: 10 },
  behind: { y: 71.7, height: 12 },
  plate: { y: { left: 6.7, right: 88.7 }, width: 300, height: 50, lean: 10 },
  /** A score has no unit and more digits: its slabs are wider and its notches closer. */
  scoreWidth: 370,
  figure: { size: 40, unit: 28, gap: 7, pad: 15 },
  chip: { pad: 13, height: 42, lean: 7, size: 30, gap: 12 },
  /** `reach` from the middle of the frame to the far end of a row of notches. */
  notches: { count: 8, y: { left: 30.7, right: 92.7 }, reach: 340, clear: 14 },
  notch: { height: 22, lean: 6, space: 4 },
} as const;

/** The width of a slab of two plays one over the other. */
const SLAB_WIDTH = `(${SCORED} ? ${TALL.scoreWidth} : ${TALL.plate.width})`;

/** The notches of the ring laid out straight, lit from the slabs outwards. */
function straightNotches(shape: PairSlants): StyleNode[] {
  const { width, notches, notch } = TALL;
  const near = `(${SLAB_WIDTH} / 2 + ${notches.clear})`;
  const pitch = `((${notches.reach} - ${near}) / ${notches.count})`;
  const wide = `(${pitch} - ${notch.space})`;
  const { lean, height } = notch;
  const points = [
    [lean, 0],
    [wide, 0],
    [`${wide} - ${lean}`, height],
    [0, height],
  ];
  return SIDES.flatMap((side) =>
    [-1, 1].flatMap((way) =>
      Array.from({ length: notches.count }, (_, i): StyleNode => {
        const from =
          way < 0
            ? `${width / 2} - ${near} - ${i + 1} * ${pitch}`
            : `${width / 2} + ${near} + ${i} * ${pitch}`;
        return {
          type: 'polygon',
          id: `${side}-notch-${way < 0 ? 'before' : 'after'}-${i}`,
          x: `${from} + 1`,
          y: notches.y[side],
          points,
          fill: notchFill(shape, { side, after: i }),
          stroke: { width: 2, colour: EDGE },
        };
      }),
    ),
  );
}

/** A line across the picture, a slab above it and one below it, the leader's with the difference. */
function overEachOther(tokens: SetTokens, shape: PairSlants): StyleNode[] {
  const { width, line, behind, plate, figure, chip } = TALL;
  const plateOf = (side: Side): StyleNode[] => {
    const box = {
      x: `${width / 2} - ${SLAB_WIDTH} / 2`,
      y: plate.y[side],
      width: SLAB_WIDTH,
      height: plate.height,
    };
    const at = { side, box, size: figure.size, unit: figure.unit };
    const difference = words(tokens, {
      id: `${side}-gap`,
      text: GAP_TEXT,
      y: centredOn(box.height / 2, chip.size),
      size: chip.size,
      colour: ACCENT,
    });
    return [
      ...ppSlab(tokens, side, box, plate.lean),
      fittedRow({
        id: `${side}-line`,
        fitId: `${side}-fit`,
        x: box.x,
        y: box.y,
        width: box.width,
        height: box.height,
        room: `${SLAB_WIDTH} - ${2 * figure.pad}`,
        gap: chip.gap,
        align: 'center',
        keeps: '50%',
        children: [
          rowOf(
            `${side}-figure`,
            box.height,
            figure.gap,
            ppWords(tokens, shape, at, centredOn(box.height / 2, figure.size)),
          ),
          {
            ...slabbed(`${side}-chip`, difference, { ...chip, fill: SURFACE }),
            y: (box.height - chip.height) / 2,
            visible: leads(side),
          },
        ],
      }),
    ];
  };
  const across = ruleAcross('line', { width, ...line }, { fill: ACCENT, edge: EDGE });
  return [
    across.edge,
    { type: 'rect', id: 'line-shadow', width, ...behind, fill: EDGE },
    across.rule,
    ...straightNotches(shape),
    ...SIDES.flatMap(plateOf),
  ];
}

export const slantComparison = (
  tokens: SetTokens,
  shape: PairSlants,
  of: PairShape,
): StyleNode[] =>
  of === 'vertical' ? overEachOther(tokens, shape) : besideEachOther(tokens, shape);

/** How many notches light, and which slab is filled. */
export function slantVars(of: PairShape): Readonly<Record<string, string>> {
  const notches = of === 'horizontal' ? RING.notches / 2 : TALL.notches.count;
  return {
    notches: `var(--leader) == 'none' ? 0 : max(1, ceil(var(--lead) * ${notches}))`,
    leftLit: lit('left'),
    rightLit: lit('right'),
  };
}
