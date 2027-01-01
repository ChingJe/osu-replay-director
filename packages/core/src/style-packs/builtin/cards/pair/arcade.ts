/** Arcade's cards of two plays: leaning slabs on hard shadows, thick rings and a ring of notches. */

import { SCORED, leads } from '../../sets/pair/compare-vars.ts';
import type { Side } from '../../sets/pair/compare-vars.ts';
import { ringNotch } from '../../sets/pair/slant-comparison.ts';
import { onChip } from '../../shared.ts';
import type { StyleNode } from '../../../types.ts';
import { ACCENT, inkOn } from '../expr.ts';
import type { Timing } from '../motion.ts';
import { cardText } from '../parts/index.ts';
import type { CardTextSpec, PartContext } from '../parts/index.ts';
import { DANGER, gradeDisc, gradeLetter } from '../vertical/results-parts.ts';
import { slab } from '../vertical/slab.ts';
import { APART, countedDifference, playFailed } from './compared.ts';
import { figureContent } from './figure.ts';
import { pairOpening } from './opening.ts';
import { entering } from './parts.ts';
import { pairResults } from './results.ts';
import type { FigureSpec, MarkedValue, PairOpeningLook, PairResultsLook } from './style.ts';

const SURFACE = 'theme.surfaceSolid';
const SHADOW = '#000000';
const QUIET = 'theme.muted';
/** What a ring that says nothing and a notch that is not lit are drawn in, as the comparison's. */
const OFF = '#3a3a3a';

/** What the released ring of Arcade reaches outside a picture, and its shadow under it. */
const PICTURE_RING = { over: 4, foot: 8 } as const;

const OPENING: PairOpeningLook = {
  bannerShade: { title: 0, lines: 0.24 },
  quiet: QUIET,
  nameWeight: 900,
  balancedTitle: true,
  frame: PICTURE_RING,
  separator: {
    width: 16,
    // A group of its own width: a row gives a polygon none.
    draw: (id, height) => ({
      type: 'group',
      id,
      width: 16,
      height,
      children: [
        {
          type: 'polygon',
          id: `${id}-slash`,
          points: [
            [10, height / 2 - 17],
            [16, height / 2 - 17],
            [6, height / 2 + 17],
            [0, height / 2 + 17],
          ],
          fill: ACCENT,
        },
      ],
    }),
  },
  divider: { width: 10, fill: ACCENT, shadow: { along: 6, beside: 2 } },
};

/** The picture in a thick ring on a hard shadow, in the accent round the play that leads. */
function grade(context: PartContext, side: Side, size: number): StyleNode[] {
  const ring = Math.round(size * 0.06);
  const drop = Math.round(size * 0.025);
  const radius = size / 2;
  return [
    {
      type: 'ellipse',
      id: 'grade-shadow',
      x: drop,
      y: drop,
      width: size,
      height: size,
      fill: SHADOW,
    },
    gradeDisc(ring / 2, radius - ring / 2),
    {
      type: 'ellipse',
      id: 'grade-ring',
      x: ring / 2,
      y: ring / 2,
      width: size - ring,
      height: size - ring,
      stroke: {
        width: ring,
        colour: `${playFailed(side)} ? ${DANGER} : ${leads(side)} ? ${ACCENT} : mix(theme.surfaceSolid, theme.text, 0.29)`,
        align: 'center',
      },
    },
    gradeLetter(context, {
      x: radius,
      y: radius,
      size: Math.round(size * 0.58),
      ssSize: Math.round(size * 0.43),
    }),
  ];
}

/** How far the shadow of a slab lies, and how far the sides of an upright card's slabs lean. */
const DROP = 6;
const TALL_LEAN = 18;

/** The slab of a pp or a score: the accent for the leader, black with an accent edge for the other. */
function figureBlock(context: PartContext, side: Side, spec: FigureSpec): StyleNode[] {
  const { width, height } = spec;
  const plate = leads(side);
  const lean = spec.withDifference === true ? TALL_LEAN : Math.round(height * 0.22);
  const size = { width, height, lean };
  const ink = `${plate} ? ${inkOn(ACCENT)} : theme.text`;
  // A play that failed is already dimmed: its words are not greyed as well.
  const soft = `${plate} ? ${inkOn(ACCENT)} : ${playFailed(side)} ? theme.text : ${QUIET}`;
  const inside = Math.round(lean * 0.3);
  return [
    {
      ...slab('figure-shadow', size, `${plate} ? ${SHADOW} : ${ACCENT}`),
      x: DROP,
      y: DROP,
    },
    slab('figure-base', size, SURFACE),
    { ...slab('figure-plate', size, ACCENT), visible: plate },
    ...figureContent(
      context,
      side,
      { ...spec, width: width - 2 * inside },
      {
        ink,
        soft,
        sub: soft,
        lead: ACCENT,
        onAccent: plate,
        leadPlate: { fill: SURFACE, slant: 8, side: 10 },
      },
    ).map((node) => ({ ...node, x: inside })),
  ];
}

/** Where the ring of notches stands, between the slabs; `disc` is the dark circle round it. */
const RING = { x: 960, y: 375, radius: 92, inner: 0.76, disc: 100, notches: 24 } as const;

/** The ring of notches, lit from the top towards the leader, round the difference. */
function ring(context: PartContext, counting: Timing): StyleNode[] {
  const { tests, motions } = context;
  const { x, y, radius, inner, disc, notches } = RING;
  const progress = motions.progress(counting);
  const difference = countedDifference(tests, progress);
  const lit = tests.named(
    'notches',
    `var(--leader) == 'none' ? 0 : max(1, ceil(var(--lead) * ${notches / 2})) * ${progress}`,
  );
  const level = "var(--leader) == 'none'";
  const word = (spec: Omit<CardTextSpec, 'x' | 'align' | 'valign' | 'font' | 'weight'>) =>
    onChip(
      cardText(context, {
        ...spec,
        x,
        align: 'center',
        valign: 'middle',
        weight: 900,
        font: 'numbers',
      }),
    );
  return [
    entering(
      'middle-difference',
      { x: 0, y: 0 },
      { visible: APART, opacity: motions.progress({ delay: 700, duration: 300 }) },
      [
        {
          type: 'ellipse',
          id: 'ring-disc',
          x: x - disc,
          y: y - disc,
          width: 2 * disc,
          height: 2 * disc,
          fill: `alpha(${SHADOW}, 0.72)`,
        },
        // One notch turned round the ring, so that all of them share one picture.
        ...Array.from({ length: notches }, (_, i): StyleNode => {
          const { side, after } = ringNotch(i, notches, { radius, inner, centre: 0 });
          return {
            type: 'group',
            id: `notch-${i}-at`,
            x,
            y,
            rotate: (i * 360) / notches,
            children: [
              {
                type: 'polygon',
                id: `notch-${i}`,
                points: ringNotch(0, notches, { radius, inner, centre: 0 }).points,
                fill: `${leads(side)} and ${lit} > ${after} ? ${ACCENT} : ${OFF}`,
              },
            ],
          };
        }),
        word({
          id: 'difference',
          text: difference.text,
          y: `${level} ? ${y} : ${y - 12}`,
          size: 46,
          colour: `${level} ? theme.text : ${ACCENT}`,
          evenFit: Math.round(radius * 1.2),
          extra: { opacity: difference.opacity },
        }),
        {
          ...word({
            id: 'difference-unit',
            text: `{${SCORED} ? 'score' : 'pp'}`,
            y: y + 28,
            size: 28,
            colour: QUIET,
          }),
          visible: `not (${level})`,
        },
      ],
    ),
  ];
}

/** A short leaning bar on its shadow under the better value, as wide as the value. */
function bar(context: PartContext, value: MarkedValue): StyleNode[] {
  const one = (id: string, by: number, fill: string): StyleNode => ({
    ...onChip(
      cardText(context, {
        id,
        visible: value.visible,
        // The value again, not to be seen: the bar under it is its plate, as wide as it is.
        text: value.template,
        x: by,
        y: value.middle + 24 + by,
        ...(value.align === 'center' ? { align: 'center' as const } : {}),
        valign: 'middle',
        size: value.size,
        weight: 900,
        colour: 'alpha(theme.text, 0)',
        font: 'numbers',
        flat: true,
        extra: { opacity: value.opacity },
      }),
    ),
    plate: { fill, slant: 4, height: 8, padding: [4, 0], radius: 0 },
  });
  return [one(`${value.id}-drop`, 3, SHADOW), one(value.id, 0, ACCENT)];
}

/** A plate with its top-left and bottom-right corners cut, as the released panels. */
const cut = (width: number, height: number): StyleNode => ({
  type: 'polygon',
  id: 'table-plate',
  points: [
    [32, 0],
    [width, 0],
    [width, height - 32],
    [width - 32, height],
    [0, height],
    [0, 32],
  ],
  fill: SURFACE,
});

/** The column of the upright card, and how far its plates lean. */
const PLATE = { x: 200, width: 680, lean: 16 } as const;

/** A plate under the song, which is as high as its lines turn out to be: one long slab, cut off. */
const titlePlate = (id: string, by: number, fill: string): StyleNode => {
  const reach = 360;
  // The sides lean by about the plate's lean over the height of the plate with a title of one line.
  const across = reach / 12;
  const left = across - PLATE.lean;
  return {
    type: 'group',
    id,
    x: PLATE.x - left + by,
    y: by,
    width: PLATE.width + left,
    height: '100%',
    clip: true,
    children: [
      {
        type: 'polygon',
        id: `${id}-slab`,
        points: [
          [left + PLATE.lean, 0],
          [left + PLATE.width, 0],
          [left + PLATE.width - across, reach],
          [left + PLATE.lean - across, reach],
        ],
        fill,
      },
    ],
  };
};

/** The plate under a player's picture and name, `height` (an expression) high. */
const headPlate = (id: string, by: number, height: string, fill: string): StyleNode => ({
  type: 'polygon',
  id,
  x: PLATE.x + by,
  y: by,
  points: [
    [PLATE.lean, 0],
    [PLATE.width, 0],
    [PLATE.width - PLATE.lean, height],
    [0, height],
  ],
  fill,
});

const RESULTS: PairResultsLook = {
  quiet: QUIET,
  nameWeight: 900,
  balancedTitle: true,
  frame: PICTURE_RING,
  labelWeight: 900,
  value: { strong: 900, weak: 700, mark: bar },
  grade,
  figure: figureBlock,
  wide: {
    gradeY: RING.y,
    figureY: 295,
    difference: ring,
    table: (width, height) => [cut(width, height)],
    rowRule: { height: 2, fill: 'alpha(theme.text, 0.12)' },
  },
  tall: {
    head: { width: 620, height: 144 },
    grade: { x: 200, size: 164 },
    figure: { x: 374, width: 506 },
    table: { x: PLATE.x, width: PLATE.width },
    title: { room: 590, line: 628 },
    labelSpacing: 0,
    step: 10,
    mapperBelow: true,
    plates: {
      title: () => [
        titlePlate('title-shadow', DROP, SHADOW),
        titlePlate('title-plate', 0, SURFACE),
      ],
      head: (_, height) => [
        headPlate('head-shadow', DROP, height, SHADOW),
        headPlate('head-plate', 0, height, SURFACE),
      ],
    },
    frame: (width, height) => [cut(width, height)],
  },
};

export const ARCADE_PAIR = { opening: pairOpening(OPENING), results: pairResults(RESULTS) };
