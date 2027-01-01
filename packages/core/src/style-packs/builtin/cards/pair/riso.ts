/** Riso's cards of two plays: paper with a second ink slipped behind it, pink for one play, blue for the other. */

import { SIDES, leads } from '../../sets/pair/compare-vars.ts';
import type { Side } from '../../sets/pair/compare-vars.ts';
import { onChip } from '../../shared.ts';
import type { StyleNode } from '../../../types.ts';
import { rect } from '../../paper-draw.ts';
import { RISO_INKS } from '../../riso-inks.ts';
import { ACCENT } from '../expr.ts';
import type { Timing } from '../motion.ts';
import { cardText } from '../parts/index.ts';
import type { PartContext } from '../parts/index.ts';
import { gradeLetter, gradePicture } from '../vertical/results-parts.ts';
import { APART, countedDifference, otherSide, playFailed } from './compared.ts';
import { figureContent } from './figure.ts';
import { pairOpening } from './opening.ts';
import { entering } from './parts.ts';
import { pairResults } from './results.ts';
import type { FigureSpec, MarkedValue, PairOpeningLook, PairResultsLook } from './style.ts';

const { secondInk, picture } = RISO_INKS;
const INK = 'theme.text';
const PAPER = 'theme.surfaceSolid';
const INKS: Readonly<Record<Side, string>> = { left: ACCENT, right: secondInk };
/** Which way the ink of a side is slipped: to the outer side of the card. */
const OUT: Readonly<Record<Side, number>> = { left: -1, right: 1 };

/** The frame of paper round a picture, and how far the ink shows beyond it. */
const FRAME = 7;
const SLIP = 10;

const FRAMED = {
  balancedTitle: true,
  wholeTitle: true,
  frame: { over: FRAME, foot: FRAME + SLIP },
  paper: (side: Side) =>
    ({
      kind: 'paper',
      frame: FRAME,
      off: [OUT[side] * SLIP, SLIP],
      ink: INKS[side],
    }) as const,
  namePlate: { fill: PAPER, inks: INKS, slip: 7 },
  starPlate: { fill: ACCENT, ink: INK },
} as const;

interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number | string;
}

/** A plate of paper at `box`, with both inks slipped behind it. */
const printed = (
  id: string,
  { x, y, width, height }: Box,
  slips: { readonly pink: readonly [number, number]; readonly blue: readonly [number, number] },
): StyleNode[] => [
  rect(`${id}-ink`, { x: x + slips.pink[0], y: y + slips.pink[1], width, height, fill: ACCENT }),
  rect(`${id}-second-ink`, {
    x: x + slips.blue[0],
    y: y + slips.blue[1],
    width,
    height,
    fill: secondInk,
  }),
  rect(`${id}-paper`, { x, y, width, height, fill: PAPER }),
];

const OPENING: PairOpeningLook = {
  ...FRAMED,
  quiet: picture.muted,
  nameWeight: 900,
  bannerInk: picture.ink,
  sheet: {
    inset: 10,
    under: (width, height) =>
      printed('banner-sheet', { x: 0, y: 0, width, height }, { pink: [-14, 4], blue: [14, 14] }),
  },
  divider: {
    width: 7,
    fill: PAPER,
    copies: [
      { id: 'ink', fill: ACCENT, beside: -7.5, width: 8 },
      { id: 'second-ink', fill: secondInk, beside: 7.5, width: 8 },
    ],
  },
};

/** The picture of the beatmap on a square of paper, the letter printed over it in both inks. */
function grade(context: PartContext, side: Side, size: number): StyleNode[] {
  const inside = size - 2 * FRAME - 6;
  const letter = gradeLetter(context, {
    x: size / 2,
    y: size / 2,
    size: Math.round(size * 0.62),
    ssSize: Math.round(size * 0.47),
  });
  // A blue light enough to read on the darkened picture.
  const own = side === 'left' ? ACCENT : `mix(${secondInk}, #ffffff, 0.4)`;
  const off = Math.round(size * 0.025);
  return [
    rect('grade-ink', {
      x: OUT[side] * SLIP,
      y: SLIP,
      width: size,
      height: size,
      fill: INKS[side],
    }),
    rect('grade-paper', { width: size, height: size, fill: PAPER }),
    {
      type: 'group',
      id: 'grade-inside',
      x: (size - inside) / 2,
      y: (size - inside) / 2,
      width: inside,
      height: inside,
      clip: true,
      children: gradePicture({ width: inside, height: inside }),
    },
    {
      ...letter,
      colour: `${playFailed(side)} ? theme.judgement.miss : ${own}`,
      shadow: { x: off, y: off, blur: 0, colour: INKS[otherSide(side)] },
      shadowIsPrint: true,
      bleed: off,
    },
  ];
}

const HOLE = { width: 8, height: 4, every: 15, inset: 6 } as const;
/** The ticket of a pp or a score: the figure on paper, a perforation, and a stub of the side's ink. */
function ticket(context: PartContext, side: Side, spec: FigureSpec): StyleNode[] {
  const { width, height } = spec;
  const stub = Math.round(height * 0.17);
  const holes = Math.floor((width - HOLE.inset) / HOLE.every);
  return [
    rect('figure-ink', { x: OUT[side] * 9, y: 9, width, height, fill: INKS[side] }),
    rect('figure-paper', { width, height, fill: PAPER }),
    rect('figure-stub', { y: height - stub, width, height: stub, fill: INKS[side] }),
    {
      type: 'repeat',
      id: 'figure-holes',
      count: String(holes),
      max: holes,
      x: HOLE.inset,
      y: height - stub - HOLE.height / 2,
      width: 0,
      height: 0,
      item: {
        type: 'rect',
        id: 'figure-hole',
        x: `index * ${HOLE.every}`,
        width: HOLE.width,
        height: HOLE.height,
        fill: INK,
      },
    },
    ...figureContent(
      context,
      side,
      { ...spec, height: height - stub },
      {
        ink: INK,
        soft: 'theme.muted',
        sub: 'theme.muted',
        lead: PAPER,
        leadPlate: { fill: ACCENT, over: secondInk, slant: 0, side: 10 },
        // The miss colour is too light on paper.
        fail: `mix(theme.judgement.miss, ${INK}, 0.4)`,
      },
    ),
  ];
}

/** The strips of the two inks from the middle, as far as each leads, and where they print over each other. */
const STRIPS = { y: 510, height: 70, core: 330, least: 40, reach: 375, off: 5, size: 50 } as const;

function strips(context: PartContext, counting: Timing): StyleNode[] {
  const { tests, motions } = context;
  const progress = motions.progress(counting);
  const difference = countedDifference(tests, progress, ' pp');
  const { y, height, core, least, reach, off } = STRIPS;
  const start = 960 - core / 2;
  const middle = { x: start, y: y - height / 2 - off, width: core, height: height + 2 * off };
  const long = (side: Side): string =>
    `${least} + (${leads(side)} ? max(24, var(--lead) * ${reach}) * ${progress} : 0)`;
  return [
    entering(
      'middle-difference',
      { x: 0, y: 0 },
      { visible: APART, opacity: motions.progress({ delay: 700, duration: 300 }) },
      [
        ...SIDES.map((side) =>
          rect(`${side}-run`, {
            x: side === 'left' ? `${start} - (${long(side)})` : start + core,
            y: y - height / 2 + OUT[side] * off,
            width: long(side),
            height,
            fill: INKS[side],
          }),
        ),
        rect('core-paper', { ...middle, fill: PAPER }),
        rect('core-under', { ...middle, fill: ACCENT }),
        rect('core-over', { ...middle, fill: secondInk, blend: 'multiply' }),
        onChip(
          cardText(context, {
            id: 'difference',
            text: difference.text,
            x: 960,
            y,
            align: 'center',
            valign: 'middle',
            size: STRIPS.size,
            weight: 900,
            colour: PAPER,
            font: 'numbers',
            evenFit: core - 30,
            extra: { opacity: difference.opacity },
          }),
        ),
      ],
    ),
  ];
}

const bar = (_: PartContext, value: MarkedValue): StyleNode[] => [
  {
    type: 'rect',
    id: value.id,
    visible: value.visible,
    y: value.reach + 21,
    width: '100%',
    height: 8,
    fill: INKS[value.side],
    opacity: value.opacity,
  },
];

const SONG_PLATE = 628;

const songPlate = (frame: number, width: number): StyleNode[] =>
  printed(
    'title',
    { x: (frame - width) / 2, y: 0, width, height: '100%' },
    { pink: [-8, -4], blue: [8, 8] },
  );

const tablePlate = (width: number, height: number): StyleNode[] =>
  printed('table', { x: 0, y: 0, width, height }, { pink: [-10, -6], blue: [10, 10] });

const RESULTS: PairResultsLook = {
  ...FRAMED,
  quiet: picture.muted,
  songColour: 'theme.muted',
  nameWeight: 900,
  labelWeight: 700,
  labelChip: INK,
  value: { strong: 900, weak: 700, mark: bar },
  grade,
  figure: ticket,
  wide: {
    gradeY: 345,
    figureY: 265,
    difference: strips,
    table: tablePlate,
    rowRule: { height: 2, fill: `alpha(${INK}, 0.4)`, dash: 8 },
    titlePlate: () => songPlate(1920, SONG_PLATE),
    songLine: 592,
  },
  tall: {
    head: { width: 640, height: 148 },
    rows: { name: 40, mods: 96 },
    drop: 6,
    space: 'scene.finalTag ? (var(--many) ? 9 : 16) : var(--many) ? 17 : 25',
    grade: { x: 200, size: 164 },
    figure: { x: 372, width: 508 },
    table: { x: 200, width: 680, inner: 28 },
    title: { room: 620, line: 680, padded: true },
    labelSpacing: 0.02,
    plates: {
      title: (width) => songPlate(1080, width + 40),
      head: () => [],
    },
    frame: tablePlate,
  },
};

export const RISO_PAIR = { opening: pairOpening(OPENING), results: pairResults(RESULTS) };
