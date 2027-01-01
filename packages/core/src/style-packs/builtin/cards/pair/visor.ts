/** Visor's cards of two plays: corner brackets straight on the picture, a ruled scale and one teal. */

import { leads } from '../../sets/pair/compare-vars.ts';
import type { Side } from '../../sets/pair/compare-vars.ts';
import { scale } from '../../sets/pair/brackets.ts';
import type { StyleNode } from '../../../types.ts';
import { brackets } from '../../bracket-draw.ts';
import { rect } from '../../paper-draw.ts';
import type { Timing } from '../motion.ts';
import { cardText } from '../parts/index.ts';
import type { PartContext } from '../parts/index.ts';
import { gradeLetter, gradePicture } from '../vertical/results-parts.ts';
import { APART, countedDifference, playFailed } from './compared.ts';
import { figureContent } from './figure.ts';
import { pairOpening } from './opening.ts';
import { entering } from './parts.ts';
import { pairResults } from './results.ts';
import type { FigureSpec, MarkedValue, PairOpeningLook, PairResultsLook } from './style.ts';

const INK = 'theme.text';
const ACCENT = 'theme.accent';
/** The brackets and scales of the play that does not lead. */
const BEHIND = 'alpha(theme.muted, 0.55)';
const DIM = 'alpha(theme.accent, 0.42)';

const STARS = 'beatmap.stars.textColour';
const LOOK = {
  starPlate: { fill: 'beatmap.stars.colour', ink: STARS, brackets: STARS },
  balancedTitle: true,
  wholeTitle: true,
  nameWeight: 700,
  bracketed: true,
  quiet: 'theme.muted',
} as const;

/** Brackets round a box, in the accent for the play ahead and the miss colour for a failed one. */
function framed(
  id: string,
  side: Side,
  box: { readonly width: number; readonly height: number; readonly arm: number },
  failed?: string,
): StyleNode {
  const colour = `${leads(side)} ? ${ACCENT} : ${BEHIND}`;
  return brackets(`${id}-frame`, {
    ...box,
    stroke: 3,
    colour: failed === undefined ? colour : `${playFailed(side)} ? ${failed} : ${colour}`,
  });
}

const SQUARE = {
  width: 6,
  draw: (id: string, height: number): StyleNode =>
    rect(id, { y: height / 2 - 3, width: 6, height: 6, fill: ACCENT }),
} as const;

const OPENING: PairOpeningLook = {
  ...LOOK,
  bannerShade: { title: 0.2, lines: 0.46 },
  plainFacts: true,
  evenFrame: true,
  separator: SQUARE,
  divider: { width: 4, fill: ACCENT, ticks: { every: 30, length: 18, width: 3 } },
};

/** The beatmap's picture in brackets, the letter in a ring of ticks. */
function grade(context: PartContext, side: Side, size: number): StyleNode[] {
  const inner = Math.round(size * 0.92);
  const inset = (size - inner) / 2;
  const radius = Math.round(inner * 0.4);
  const colour = `${playFailed(side)} ? theme.judgement.miss : ${leads(side)} ? ${ACCENT} : ${BEHIND}`;
  const ticks = 24;
  return [
    {
      type: 'group',
      id: 'grade-inside',
      x: inset,
      y: inset,
      width: inner,
      height: inner,
      clip: true,
      children: [
        ...gradePicture({ width: inner, height: inner }),
        rect('grade-shade', {
          width: inner,
          height: inner,
          fill: `${playFailed(side)} ? alpha(#3c080c, 0.6) : alpha(#000000, 0.25)`,
        }),
      ],
    },
    {
      type: 'ellipse',
      id: 'grade-ring',
      x: size / 2 - radius,
      y: size / 2 - radius,
      width: 2 * radius,
      height: 2 * radius,
      fill: 'alpha(#000000, 0)',
      stroke: { width: 2, colour, align: 'inside' },
    },
    {
      type: 'repeat',
      id: 'grade-ticks',
      count: String(ticks),
      max: ticks,
      x: size / 2,
      y: size / 2,
      width: 0,
      height: 0,
      item: {
        type: 'group',
        id: 'grade-tick',
        x: 0,
        y: 0,
        width: 0,
        height: 0,
        rotate: `index * ${360 / ticks}`,
        origin: [0, 0],
        children: [
          {
            type: 'rect',
            id: 'grade-mark',
            x: -1,
            y: `-(${radius} + (mod(index, 6) == 0 ? ${Math.round(inner * 0.058)} : ${Math.round(inner * 0.03)}))`,
            width: 2,
            height: `mod(index, 6) == 0 ? ${Math.round(inner * 0.058)} : ${Math.round(inner * 0.03)}`,
            fill: colour,
          },
        ],
      },
    },
    framed(
      'grade',
      side,
      { width: size, height: size, arm: Math.round(size * 0.18) },
      'theme.judgement.miss',
    ),
    gradeLetter(context, {
      x: size / 2,
      y: size / 2,
      size: Math.round(inner * 0.56),
      ssSize: Math.round(inner * 0.42),
    }),
  ];
}

function figure(context: PartContext, side: Side, spec: FigureSpec): StyleNode[] {
  const { width, height } = spec;
  return [
    framed('figure', side, { width, height, arm: 26 }),
    ...figureContent(context, side, spec, {
      ink: `${leads(side)} ? ${ACCENT} : ${INK}`,
      soft: 'theme.muted',
      sub: 'theme.muted',
      lead: ACCENT,
    }),
  ];
}

const SCALE = {
  x: 960,
  y: 540,
  reach: 540,
  text: { y: 454, size: 44, between: [570, 1350] },
} as const;

/** The scale of the gameplay comparison: zero in the middle, a hollow pointer at the difference. */
function ruler(context: PartContext, counting: Timing): StyleNode[] {
  const { tests, motions } = context;
  const progress = motions.progress(counting);
  const difference = countedDifference(tests, progress, ' pp');
  const [from, to] = SCALE.text.between;
  const share = `var(--lead) * ${progress}`;
  const swing = `(var(--leader) == 'none' ? 0 : ${leads('left')} ? -${share} : ${share})`;
  return [
    entering(
      'middle-difference',
      { x: 0, y: 0 },
      { visible: APART, opacity: motions.progress({ delay: 700, duration: 300 }) },
      [
        ...scale({
          id: 'middle-scale',
          x: SCALE.x,
          y: SCALE.y,
          reach: SCALE.reach,
          towards: 'up',
          pointer: { near: 30, far: 56, half: 17 },
          ticks: DIM,
          share,
        }),
        cardText(context, {
          id: 'difference',
          text: difference.text,
          x: `max(${from}, min(${to}, ${SCALE.x} + ${SCALE.reach} * ${swing}))`,
          y: SCALE.text.y,
          align: 'center',
          valign: 'middle',
          size: SCALE.text.size,
          weight: 700,
          colour: `var(--leader) == 'none' ? ${INK} : ${ACCENT}`,
          font: 'numbers',
          extra: { opacity: difference.opacity },
        }),
      ],
    ),
  ];
}

/** The lower corners of a bracket under the better figure. */
function corners(_: PartContext, value: MarkedValue): StyleNode[] {
  const line = value.reach + 21;
  const up = { y: line - 9, width: 3, height: 12, fill: ACCENT };
  const along = { y: line, width: 14, height: 3, fill: ACCENT };
  return [
    {
      // A group as large as the value, so that its corners are placed from the value's own box.
      type: 'group',
      id: value.id,
      visible: value.visible,
      opacity: value.opacity,
      width: '100%',
      height: '100%',
      children: [
        { type: 'rect', id: `${value.id}-a`, ...along, x: -6 },
        { type: 'rect', id: `${value.id}-b`, ...up, x: -6 },
        { type: 'rect', id: `${value.id}-c`, ...along, x: '100%', translate: [-8, 0] },
        { type: 'rect', id: `${value.id}-d`, ...up, x: '100%', translate: [3, 0] },
      ],
    },
  ];
}

const tableFrame = (width: number, height: number): StyleNode[] => [
  brackets('table-frame', { width, height, arm: 24, stroke: 3 }),
];

const RESULTS: PairResultsLook = {
  ...LOOK,
  songColour: 'theme.muted',
  labelWeight: 500,
  value: { best: ACCENT, strong: 700, weak: 500, mark: corners },
  grade,
  figure,
  wide: {
    gradeY: 345,
    figureY: 265,
    difference: ruler,
    table: tableFrame,
    rowRule: { height: 2, fill: 'alpha(theme.accent, 0.2)' },
    creditCaption: true,
  },
  tall: {
    head: { width: 640, height: 130 },
    grade: { x: 200, size: 164 },
    figure: { x: 380, width: 500 },
    table: { x: 200, width: 680, inner: 22 },
    mapperBelow: true,
    title: { room: 620, line: 668 },
    labelSpacing: 0.04,
    space: 'scene.finalTag ? (var(--many) ? 10 : 18) : var(--many) ? 20 : 29',
    plates: {
      title: (width) => [
        brackets('title-frame', {
          x: (1080 - width - 40) / 2,
          width: width + 40,
          height: '100%',
          arm: 16,
          stroke: 3,
        }),
      ],
      head: () => [],
    },
    frame: tableFrame,
  },
};

export const VISOR_PAIR = { opening: pairOpening(OPENING), results: pairResults(RESULTS) };
