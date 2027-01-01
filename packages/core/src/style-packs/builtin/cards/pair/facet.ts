/** Facet's cards of two plays: cut plates, and a cut stone for the figure and the grade of the play ahead. */

import { SCORED, leads } from '../../sets/pair/compare-vars.ts';
import type { Side } from '../../sets/pair/compare-vars.ts';
import type { StyleNode } from '../../../types.ts';
import { CUT_COLOURS, CUT_STROKE, cutEdge, cutPlate } from '../../cut-draw.ts';
import {
  gemBezel,
  gemInk,
  gemSetting,
  gemStone,
  insetCut,
  whenFlat,
  whenGem,
} from '../../gem-draw.ts';
import { rect } from '../../paper-draw.ts';
import { ACCENT } from '../expr.ts';
import type { Timing } from '../motion.ts';
import { cardText } from '../parts/index.ts';
import type { PartContext } from '../parts/index.ts';
import { gradeLetter, gradePicture } from '../vertical/results-parts.ts';
import { LEVEL, playFailed } from './compared.ts';
import { figureContent } from './figure.ts';
import { pairOpening } from './opening.ts';
import { entering } from './parts.ts';
import { pairResults } from './results.ts';
import type { FigureSpec, MarkedValue, PairOpeningLook, PairResultsLook } from './style.ts';

const INK = 'theme.text';
const MUTED = 'theme.muted';
const SURFACE = 'theme.surfaceSolid';
const { light: LIGHT, outline: OUTLINE } = CUT_COLOURS;

const LOOK = {
  balancedTitle: true,
  wholeTitle: true,
  nameWeight: 700,
  quiet: MUTED,
  cutPicture: true,
  frame: { over: 6, foot: 6 },
  starPlate: { fill: 'beatmap.stars.colour', ink: 'beatmap.stars.textColour', cut: 10 },
} as const;

const SQUARE = {
  width: 8,
  draw: (id: string, height: number): StyleNode =>
    rect(id, { y: height / 2 - 4, width: 8, height: 8, fill: 'theme.accent' }),
} as const;

const OPENING: PairOpeningLook = {
  ...LOOK,
  bannerShade: { title: 0.18, lines: 0.36 },
  separator: SQUARE,
  divider: { width: 14, fill: LIGHT, point: { length: 18, outline: OUTLINE } },
};

type Point = readonly [number, number];
const diamond = (centre: number, half: number): Point[] => [
  [centre, centre - half],
  [centre + half, centre],
  [centre, centre + half],
  [centre - half, centre],
];

const shape = (
  id: string,
  points: Point[],
  more: Readonly<Record<string, unknown>>,
): StyleNode => ({ type: 'polygon', id, points, ...more });

/** The beatmap's picture in the diamond of half diagonal `half` round `centre`. */
function diamondPicture(side: Side, centre: number, half: number): StyleNode {
  const turned = Math.floor((2 * half) / Math.SQRT2);
  const whole = 2 * half;
  const back = -(whole - turned) / 2;
  return {
    type: 'group',
    id: 'grade-inside',
    x: centre - turned / 2,
    y: centre - turned / 2,
    width: turned,
    height: turned,
    rotate: 45,
    origin: ['50%', '50%'],
    clip: true,
    children: [
      {
        type: 'group',
        id: 'grade-straight',
        x: back,
        y: back,
        width: whole,
        height: whole,
        rotate: -45,
        origin: ['50%', '50%'],
        children: [
          ...gradePicture({ width: whole, height: whole }),
          rect('grade-failed', {
            width: whole,
            height: whole,
            fill: 'alpha(#3c080c, 0.75)',
            visible: playFailed(side),
          }),
        ],
      },
    ],
  };
}

/** A cut stone's setting round the grade of the play ahead, two thin lines round the other. */
function grade(context: PartContext, side: Side, size: number, tall?: boolean): StyleNode[] {
  const centre = size / 2;
  // Side by side the rhombus stands out of its square, as on the card of one play.
  const half = Math.round(size * (tall === true ? 0.5 : 0.56));
  const k = half / 292;
  const px = (value: number): number => Math.round(value * k * 10) / 10;
  const bezel = gemBezel(
    'grade-gem',
    {
      middle: centre,
      line: px(292),
      outer: px(284),
      ridge: px(266),
      inner: px(244),
      claw: px(40),
      reach: px(30),
      glint: [0.28, 0.7],
    },
    ACCENT,
  );
  const ahead = leads(side);
  const edge = `${playFailed(side)} ? theme.judgement.miss : ${OUTLINE}`;
  const onlyAhead = (id: string, children: StyleNode[]): StyleNode => ({
    type: 'group',
    id,
    visible: ahead,
    width: size,
    height: size,
    children,
  });
  const behind = (node: StyleNode): StyleNode => ({ ...node, visible: `not (${ahead})` });
  return [
    behind(
      shape('grade-plate', diamond(centre, half - 1), {
        fill: SURFACE,
        stroke: { width: 2, colour: edge, join: 'miter' },
      }),
    ),
    onlyAhead('grade-under', [
      whenFlat(
        shape('grade-flat', diamond(centre, half), {
          fill: SURFACE,
          stroke: { width: 3, colour: LIGHT, join: 'miter' },
        }),
      ),
      ...bezel.under.map(whenGem),
    ]),
    diamondPicture(side, centre, half - 10),
    behind(
      shape('grade-line', diamond(centre, half - 10), {
        stroke: { width: 1.5, colour: edge, join: 'miter' },
      }),
    ),
    onlyAhead('grade-over', bezel.over.map(whenGem)),
    gradeLetter(context, {
      x: centre,
      y: centre,
      size: Math.round(half * (tall === true ? 0.96 : 1.08)),
      ssSize: Math.round(half * 0.8),
    }),
  ];
}

const CUT = 28;
const STONE_GAP = 5;

/** The stone under the figure of the play ahead, its lower faces kept clear of what is written. */
function stone(spec: FigureSpec): StyleNode[] {
  const { width, height, tall } = spec;
  const corners = tall === true ? (['tl', 'bl'] as const) : (['tl', 'br'] as const);
  const box = (inset: number, cut: number) => ({
    x0: inset,
    y0: inset,
    x1: width - inset,
    y1: height - inset,
    cut: Object.fromEntries(corners.map((corner) => [corner, cut])),
  });
  const faces = (id: string, bottom: number, lower: number): StyleNode[] =>
    gemStone(id, box(STONE_GAP, insetCut(CUT, STONE_GAP)), ACCENT, {
      bright: 54,
      top: 5,
      bottom,
      left: 9,
      lower,
      right: 12,
      dark: 34,
    });
  const shown = (when: string, nodes: StyleNode[], id: string): StyleNode => ({
    type: 'group',
    id,
    visible: when,
    width,
    height,
    children: nodes,
  });
  return [
    whenGem(gemSetting('figure-setting', box(CUT_STROKE / 2, CUT), ACCENT)),
    whenGem(
      shown(`not (${SCORED})`, faces('figure-gem', 8, tall === true ? 36 : 14), 'figure-pp-gem'),
    ),
    whenGem(shown(SCORED, faces('figure-cut', 4, 6), 'figure-score-gem')),
    whenFlat(
      cutPlate('figure-flat', {
        width,
        height,
        cut: CUT,
        corners: tall === true ? 'tl bl' : 'tl br',
        fill: ACCENT,
        line: null,
      }),
    ),
  ];
}

function figure(context: PartContext, side: Side, spec: FigureSpec): StyleNode[] {
  const { width, height, tall } = spec;
  const ahead = leads(side);
  const dark = gemInk(ACCENT);
  return [
    {
      type: 'group',
      id: 'figure-plate',
      visible: ahead,
      width,
      height,
      children: stone(spec),
    },
    {
      ...cutPlate('figure-back', {
        width,
        height,
        cut: CUT,
        corners: tall === true ? 'tl bl' : 'tl br',
        fill: SURFACE,
      }),
      visible: `not (${ahead})`,
    },
    ...figureContent(context, side, spec, {
      ink: `${ahead} ? ${dark} : ${INK}`,
      soft: `${ahead} ? ${dark} : ${MUTED}`,
      sub: `${ahead} ? ${dark} : ${MUTED}`,
      onAccent: ahead,
      lead: LIGHT,
      leadPlate: { fill: SURFACE, slant: 0, side: 10, level: true },
      keep: 30,
    }),
  ];
}

const CHIP = { x: 926, width: 68, height: 50, cut: 9 } as const;

/** A tie alone has a chip of its own, between the two plates. */
function tie(context: PartContext, counting: Timing): StyleNode[] {
  const { motions } = context;
  const middle = 295 + 80;
  return [
    entering(
      'middle-difference',
      { x: 0, y: 0 },
      { visible: LEVEL, opacity: motions.progress(counting) },
      [
        cutPlate('tie-plate', {
          x: CHIP.x,
          y: middle - CHIP.height / 2,
          width: CHIP.width,
          height: CHIP.height,
          cut: CHIP.cut,
          fill: SURFACE,
        }),
        cardText(context, {
          id: 'difference',
          text: 'Tie',
          x: 960,
          y: middle,
          align: 'center',
          valign: 'middle',
          size: 34,
          weight: 700,
          colour: LIGHT,
          font: 'numbers',
        }),
      ],
    ),
  ];
}

/** A short bar with pointed ends under the better figure, as wide as the figure. */
function bar(_: PartContext, value: MarkedValue): StyleNode[] {
  const fill = 'theme.accent';
  const y = value.reach + 18;
  const end = (id: string, points: Point[], at: Record<string, unknown>): StyleNode =>
    shape(`${value.id}-${id}`, points, { y, fill, ...at });
  return [
    {
      // A group as large as the value, so that its ends are placed from the value's own box.
      type: 'group',
      id: value.id,
      visible: value.visible,
      opacity: value.opacity,
      width: '100%',
      height: '100%',
      children: [
        // Two halves, each moved in by an end: a size cannot be a share less some px.
        rect(`${value.id}-a`, { x: 3, y, width: '50%', height: 8, fill }),
        {
          type: 'rect',
          id: `${value.id}-b`,
          x: '50%',
          translate: [-3, 0],
          y,
          width: '50%',
          height: 8,
          fill,
        },
        end(
          'c',
          [
            [0, 4],
            [6, 0],
            [6, 8],
          ],
          { x: -3 },
        ),
        end(
          'd',
          [
            [6, 4],
            [0, 0],
            [0, 8],
          ],
          { x: '100%', translate: [-3, 0] },
        ),
      ],
    },
  ];
}

const tableFrame = (width: number, height: number): StyleNode[] => [
  cutPlate('table-frame', { width, height, cut: 26, fill: SURFACE }),
  cutEdge('table-mark', { cut: 26 }),
];

/**
 * A cut plate as high as what hugs it: a polygon cannot be a share of a height, so the caps are
 * polygons at the two ends and the rest rectangles of half the height each.
 */
function huggingCut(x: number, width: number, cut: number): StyleNode[] {
  // A group as large as what hugs it: a hug group places the parts with no share of its size by
  // what stands on the plate, not by the plate.
  return [
    {
      type: 'group',
      id: 'title-plate',
      width: '100%',
      height: '100%',
      children: cutParts(x, width, cut),
    },
  ];
}

function cutParts(x: number, width: number, cut: number): StyleNode[] {
  const fill = SURFACE;
  const line = (id: string, at: Record<string, unknown>): StyleNode =>
    ({ type: 'rect', id: `title-${id}`, fill: OUTLINE, ...at }) as StyleNode;
  const block = (id: string, at: Record<string, unknown>): StyleNode =>
    ({ type: 'rect', id: `title-${id}`, fill, ...at }) as StyleNode;
  const right = x + width;
  return [
    block('middle', { x: x + cut, width: width - 2 * cut, height: '100%' }),
    block('left', { x, y: cut, width: cut, height: '50%' }),
    block('left-low', { x, y: '50%', width: cut, height: '50%' }),
    block('right', { x: right - cut, width: cut, height: '50%' }),
    block('right-low', {
      x: right - cut,
      y: '50%',
      translate: [0, -cut],
      width: cut,
      height: '50%',
    }),
    shape(
      'title-top',
      [
        [x, cut],
        [x + cut, 0],
        [x + cut, cut],
      ],
      { fill },
    ),
    shape(
      'title-foot',
      [
        [0, -cut],
        [cut, -cut],
        [0, 0],
      ],
      { x: right - cut, y: '100%', fill },
    ),
    line('over', { x: x + cut, width: width - cut, height: CUT_STROKE }),
    line('under', {
      x,
      y: '100%',
      translate: [0, -CUT_STROKE],
      width: width - cut,
      height: CUT_STROKE,
    }),
    line('west', { x, y: cut, width: CUT_STROKE, height: '50%' }),
    line('west-low', { x, y: '50%', width: CUT_STROKE, height: '50%' }),
    line('east', { x: right - CUT_STROKE, width: CUT_STROKE, height: '50%' }),
    line('east-low', {
      x: right - CUT_STROKE,
      y: '50%',
      translate: [0, -cut],
      width: CUT_STROKE,
      height: '50%',
    }),
    shape(
      'title-cut',
      [
        [x, cut],
        [x + cut, 0],
      ],
      {
        close: 'none',
        stroke: { width: CUT_STROKE, colour: OUTLINE },
      },
    ),
    shape(
      'title-cut-low',
      [
        [0, 0],
        [cut, -cut],
      ],
      {
        x: right - cut,
        y: '100%',
        close: 'none',
        stroke: { width: CUT_STROKE, colour: OUTLINE },
      },
    ),
    shape(
      'title-mark',
      [
        [x, 0],
        [x + cut - 4, 0],
        [x, cut - 4],
      ],
      { fill: 'theme.accent' },
    ),
  ];
}

const HEAD_PLATE = { x: 200, width: 680, cut: 24 } as const;

const RESULTS: PairResultsLook = {
  ...LOOK,
  songColour: MUTED,
  labelWeight: 800,
  value: { strong: 700, weak: 500, mark: bar },
  grade,
  figure,
  wide: {
    gradeY: 375,
    figureY: 295,
    figureAt: { x: 456, width: 460 },
    differenceInFigure: true,
    difference: tie,
    table: tableFrame,
    rowRule: { height: 2, fill: 'alpha(theme.accent, 0.22)' },
  },
  tall: {
    head: { width: 640, height: 130 },
    grade: { x: 210, size: 164 },
    figure: { x: 392, width: 488 },
    table: { x: 200, width: 680, inner: 28 },
    title: { room: 590, line: 632 },
    mapperBelow: true,
    space: 'scene.finalTag ? (var(--many) ? 10 : 17) : var(--many) ? 20 : 28',
    labelSpacing: 0.02,
    plates: {
      title: () => huggingCut(HEAD_PLATE.x, HEAD_PLATE.width, HEAD_PLATE.cut),
      // A little past the rows it stands behind: their mods would touch its lower line.
      head: (_, height) => [
        cutPlate('head-plate', {
          x: HEAD_PLATE.x,
          y: -6,
          width: HEAD_PLATE.width,
          height: `(${height}) + 12`,
          cut: HEAD_PLATE.cut,
          fill: SURFACE,
        }),
        cutEdge('head-mark', { x: HEAD_PLATE.x, y: -6, cut: HEAD_PLATE.cut }),
      ],
      credit: () => [
        cutPlate('credit-plate', {
          x: HEAD_PLATE.x,
          width: HEAD_PLATE.width,
          height: 44,
          cut: 10,
          fill: SURFACE,
        }),
      ],
    },
    frame: tableFrame,
  },
};

export const FACET_PAIR = { opening: pairOpening(OPENING), results: pairResults(RESULTS) };
