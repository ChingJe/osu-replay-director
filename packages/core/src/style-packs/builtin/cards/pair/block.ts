/** Block's cards of two plays: square black blocks, the leader's yellow, and a white bar between them. */

import { SCORED, leads } from '../../sets/pair/compare-vars.ts';
import type { Side } from '../../sets/pair/compare-vars.ts';
import type { StyleNode } from '../../../types.ts';
import { ACCENT, inkOn } from '../expr.ts';
import type { Timing } from '../motion.ts';
import { cardText, strut } from '../parts/index.ts';
import type { PartContext } from '../parts/index.ts';
import { DANGER, gradeLetter, gradePicture } from '../vertical/results-parts.ts';
import { APART, countedDifference, LEVEL, playFailed } from './compared.ts';
import { figureContent } from './figure.ts';
import { pairOpening } from './opening.ts';
import { entering } from './parts.ts';
import { pairResults } from './results.ts';
import type { FigureSpec, MarkedValue, PairOpeningLook, PairResultsLook } from './style.ts';

const SURFACE = 'theme.surfaceSolid';
/** Where the blocks of the figures stand, side by side. */
const FIGURE = { y: 305, height: 160 } as const;
const QUIET = 'theme.muted';

/** What the released frame of Block reaches outside a picture: the frame, and the bar under it. */
const PICTURE_FRAME = { over: 6, foot: 16 } as const;

const OPENING: PairOpeningLook = {
  bannerShade: { title: 0.18, lines: 0.36 },
  quiet: QUIET,
  nameWeight: 800,
  balancedTitle: true,
  frame: PICTURE_FRAME,
  separator: {
    width: 10,
    draw: (id, height) => ({
      type: 'rect',
      id,
      y: height / 2 - 5,
      width: 10,
      height: 10,
      fill: ACCENT,
    }),
  },
  divider: { width: 12, fill: 'theme.text' },
};

const rect = (
  id: string,
  box: {
    readonly x?: number;
    readonly y?: number | string;
    readonly width: number | string;
    readonly height: number | string;
  },
  fill: string,
  visible?: string,
): StyleNode => ({
  type: 'rect',
  id,
  ...(visible === undefined ? {} : { visible }),
  ...box,
  fill,
});

/** A square frame on a bar: the accent's under the play that leads. */
function grade(context: PartContext, side: Side, size: number): StyleNode[] {
  const bar = Math.round(size * 0.055);
  const square = size - bar;
  const frame = Math.round(size * 0.043);
  const inside = square - 2 * frame;
  const quiet = 'mix(theme.surfaceSolid, theme.text, 0.3)';
  return [
    rect('grade-frame', { x: bar / 2, width: square, height: square }, SURFACE),
    {
      type: 'group',
      id: 'grade-inside',
      x: bar / 2 + frame,
      y: frame,
      width: inside,
      height: inside,
      clip: true,
      children: gradePicture({ width: inside, height: inside }),
    },
    rect(
      'grade-bar',
      { x: bar / 2, y: square, width: square, height: bar },
      `${playFailed(side)} ? ${DANGER} : ${leads(side)} ? ${ACCENT} : ${quiet}`,
    ),
    gradeLetter(context, {
      x: size / 2,
      y: square / 2,
      size: Math.round(square * 0.76),
      ssSize: Math.round(square * 0.57),
    }),
  ];
}

/** How much shorter the block of the play behind is, side by side. */
const SHORT = 28;
const UNDER_SIZE = 68;

/** The block of a pp or a score: yellow for the leader, black with a yellow edge for the other. */
function figureBlock(context: PartContext, side: Side, spec: FigureSpec): StyleNode[] {
  const { width, height } = spec;
  const plate = leads(side);
  // Over each other the two blocks are as high as each other: the difference stands in one.
  const short =
    spec.withDifference === true
      ? null
      : context.tests.named('short', `not (${plate}) and not (${LEVEL})`);
  const top = short === null ? 0 : `${short} ? ${SHORT} : 0`;
  const tall = short === null ? height : `${short} ? ${height - SHORT} : ${height}`;
  const ink = `${plate} ? ${inkOn(ACCENT)} : theme.text`;
  const inked = `${plate} ? ${inkOn(ACCENT)}`;
  // The shorter block takes a smaller figure where something stands under it, and its two rows
  // stand lower by as much as their middles do.
  const under = `${playFailed(side)} or ${SCORED}`;
  const sized =
    short === null ? spec.size : `${short} and (${under}) ? ${UNDER_SIZE} : ${spec.size}`;
  const lowered = (node: StyleNode): StyleNode => {
    if (short === null) return node;
    const by = node.id === 'figure-row' ? `(${under} ? 19 : ${SHORT / 2})` : '5';
    return { ...node, y: `${short} ? ${by} : 0` };
  };
  return [
    rect('figure-base', { y: top, width, height: tall }, SURFACE),
    { ...rect('figure-plate', { y: top, width, height: tall }, ACCENT), visible: plate },
    rect('figure-edge', { y: top, width, height: 5 }, ACCENT, `not (${plate})`),
    ...figureContent(
      context,
      side,
      { ...spec, size: sized },
      {
        ink,
        soft: `${inked} : ${ACCENT}`,
        sub: `${inked} : ${QUIET}`,
        lead: ink,
        onAccent: plate,
      },
    ).map(lowered),
  ];
}

/** The difference on a small block with a yellow edge, over the leader's block, or between two level ones. */
function margin(context: PartContext, counting: Timing): StyleNode[] {
  const { motions } = context;
  const difference = countedDifference(context.tests, motions.progress(counting), ' pp');
  const height = 54;
  const block = (id: string, when: string, align: string, y: number): StyleNode => ({
    type: 'group',
    id: `middle-margin-${id}`,
    visible: `${APART} and ${when}`,
    x: 450,
    y,
    width: 1020,
    height,
    layout: { direction: 'row', gap: 0, align },
    children: [
      {
        type: 'group',
        id: `margin-${id}`,
        hug: true,
        padding: [0, 18, 0, 18],
        children: [
          strut(`margin-${id}-strut`, 0, height),
          rect(`margin-${id}-plate`, { width: '100%', height }, SURFACE),
          rect(`margin-${id}-edge`, { width: '100%', height: 5 }, ACCENT),
          {
            ...cardText(context, {
              id: `difference-${id}`,
              text: difference.text,
              y: height / 2,
              valign: 'middle',
              size: 40,
              weight: 900,
              colour: ACCENT,
              font: 'numbers',
              extra: { textEdge: 'cap', opacity: difference.opacity },
            }),
            uppercase: true,
          },
        ],
      },
    ],
  });
  const over = FIGURE.y - 60;
  return [
    entering(
      'middle-difference',
      { x: 0, y: 0 },
      { opacity: motions.progress({ delay: 700, duration: 300 }) },
      [
        block('left', "var(--leader) == 'left'", 'start', over),
        block('right', "var(--leader) == 'right'", 'end', over),
        block(
          'level',
          "var(--leader) == 'none'",
          'center',
          FIGURE.y + (FIGURE.height - height) / 2,
        ),
      ],
    ),
  ];
}

const underline = (_: PartContext, value: MarkedValue): StyleNode[] => [
  {
    type: 'rect',
    id: value.id,
    visible: value.visible,
    y: value.reach + 22,
    width: '100%',
    height: 6,
    fill: ACCENT,
    opacity: value.opacity,
  },
];

const plate = (id: string, width: number, height: number | string): StyleNode =>
  rect(id, { x: (1080 - width) / 2, width, height }, SURFACE);

const RESULTS: PairResultsLook = {
  quiet: QUIET,
  nameWeight: 800,
  balancedTitle: true,
  frame: PICTURE_FRAME,
  labelWeight: 800,
  value: { strong: 800, weak: 600, mark: underline },
  grade,
  figure: figureBlock,
  wide: {
    gradeY: 385,
    figureY: FIGURE.y,
    difference: margin,
    table: (width, height) => [rect('table-plate', { width, height }, SURFACE)],
    rowRule: { height: 2, fill: 'alpha(theme.text, 0.1)' },
    creditCaption: true,
  },
  tall: {
    head: { width: 640, height: 144 },
    grade: { x: 200, size: 164 },
    figure: { x: 372, width: 508 },
    table: { x: 200, width: 680 },
    title: { room: 620, line: 680, padded: true },
    labelSpacing: 0.02,
    step: 8,
    plates: {
      title: () => [plate('title-plate', 680, '100%')],
      head: (_, height) => [plate('head-plate', 680, height)],
      credit: () => [plate('credit-plate', 680, 40)],
    },
    frame: (width, height) => [rect('table-plate', { width, height }, SURFACE)],
  },
};

export const BLOCK_PAIR = { opening: pairOpening(OPENING), results: pairResults(RESULTS) };
