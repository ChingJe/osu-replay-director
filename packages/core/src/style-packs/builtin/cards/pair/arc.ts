/** Arc's cards of two plays: no boxes but the accent's under the leader, the figures between thin lines. */

import { SIDES, barLength, leads } from '../../sets/pair/compare-vars.ts';
import type { Side } from '../../sets/pair/compare-vars.ts';
import { SECONDARY_TEXT } from '../../shared.ts';
import type { StyleNode } from '../../../types.ts';
import { ACCENT, cornerRadius, inkOn } from '../expr.ts';
import type { Timing } from '../motion.ts';
import { cardText } from '../parts/index.ts';
import type { PartContext } from '../parts/index.ts';
import { gradeDisc, gradeLetter } from '../vertical/results-parts.ts';
import { APART, countedDifference, playFailed } from './compared.ts';
import { figureContent } from './figure.ts';
import { pairOpening } from './opening.ts';
import { entering } from './parts.ts';
import { mirrored, pairResults } from './results.ts';
import type { FigureSpec, MarkedValue, PairOpeningLook, PairResultsLook } from './style.ts';

const LINES = 'alpha(theme.text, 0.22)';

const OPENING: PairOpeningLook = {
  quiet: SECONDARY_TEXT,
  nameWeight: 800,
  divider: { width: 4, fill: SECONDARY_TEXT },
};

/** The grade on the beatmap's picture in a ring: the accent's for the play that leads. */
function ringedGrade(context: PartContext, side: Side, size: number): StyleNode[] {
  const line = 12;
  const quiet = 'mix(theme.surfaceSolid, theme.text, 0.3)';
  const failed = 'mix(theme.surfaceSolid, theme.judgement.miss, 0.5)';
  return [
    gradeDisc(line, size / 2 - line),
    {
      type: 'ellipse',
      id: 'grade-ring',
      width: size,
      height: size,
      stroke: {
        width: line,
        colour: `${playFailed(side)} ? ${failed} : ${leads(side)} ? ${ACCENT} : ${quiet}`,
        align: 'inside',
      },
    },
    gradeLetter(context, {
      x: size / 2,
      y: size / 2,
      size: Math.round(size * 0.58),
      ssSize: Math.round(size * 0.43),
    }),
  ];
}

/** The pp or the score of a side, on a block of the accent for the play that leads. */
function figureBlock(context: PartContext, side: Side, spec: FigureSpec): StyleNode[] {
  const plate = leads(side);
  const ink = `${plate} ? ${inkOn(ACCENT)} : theme.text`;
  const soft = `${plate} ? ${inkOn(ACCENT)} : ${SECONDARY_TEXT}`;
  return [
    {
      type: 'rect',
      id: 'figure-plate',
      visible: plate,
      width: spec.width,
      height: spec.height,
      radius: cornerRadius(context.tokens),
      fill: ACCENT,
    },
    ...figureContent(context, side, spec, { ink, soft, sub: soft, lead: ink, onAccent: plate }),
  ];
}

const TRACKS = { x: 380, y: 505, width: 440, height: 10 } as const;
/** How much of its track the play behind loses at a whole lead. */
const LOST = 0.6;

/** The tracks of the comparison in the play, the difference between them. */
function tracks(context: PartContext, counting: Timing): StyleNode[] {
  const { motions } = context;
  const { x, y, width, height } = TRACKS;
  const grown = motions.progress({ delay: 800, duration: 700 });
  const difference = countedDifference(context.tests, motions.progress(counting), ' pp');
  return [
    entering(
      'middle-tracks',
      { x: 0, y, width: 1920, height },
      { visible: APART, opacity: motions.progress({ delay: 700, duration: 300 }) },
      [
        ...SIDES.flatMap((side): StyleNode[] => {
          const at = mirrored(side, x, width);
          const length = `${barLength(side, width, LOST)} * ${grown}`;
          return [
            {
              type: 'rect',
              id: `${side}-bed`,
              x: at,
              width,
              height,
              fill: 'alpha(theme.text, 0.18)',
            },
            {
              type: 'rect',
              id: `${side}-track`,
              x: side === 'left' ? `${at + width} - ${length}` : at,
              width: length,
              height,
              fill: `${leads(side)} ? ${ACCENT} : ${SECONDARY_TEXT}`,
            },
          ];
        }),
        cardText(context, {
          id: 'difference',
          text: difference.text,
          x: 960,
          y: height / 2,
          align: 'center',
          valign: 'middle',
          size: 54,
          weight: 900,
          colour: `var(--leader) == 'none' ? theme.text : ${ACCENT}`,
          font: 'numbers',
          evenFit: 1920 - 2 * (x + width) - 24,
          extra: { textEdge: 'cap', opacity: difference.opacity },
        }),
      ],
    ),
  ];
}

/** The lines over and under the table, their upper edges at `top` and `bottom`. */
const rules = (width: number, top: number, bottom: number): StyleNode[] => [
  { type: 'rect', id: 'table-top', y: top, width, height: 2, fill: LINES },
  { type: 'rect', id: 'table-bottom', y: bottom, width, height: 2, fill: LINES },
];

const underline = (_: PartContext, value: MarkedValue): StyleNode[] => [
  {
    type: 'rect',
    id: value.id,
    visible: value.visible,
    y: value.reach + 24,
    width: '100%',
    height: 5,
    fill: ACCENT,
    opacity: value.opacity,
  },
];

const RESULTS: PairResultsLook = {
  quiet: SECONDARY_TEXT,
  nameWeight: 800,
  labelWeight: 800,
  value: { strong: 900, weak: 700, mark: underline },
  grade: ringedGrade,
  figure: figureBlock,
  wide: {
    gradeY: 345,
    figureY: 265,
    difference: tracks,
    table: (width, height) => rules(width, -1, height - 1),
    rowRule: { height: 2, fill: 'alpha(theme.text, 0.12)' },
  },
  tall: {
    head: { width: 680, height: 130 },
    grade: { x: 190, size: 164 },
    figure: { x: 378, width: 502 },
    table: { x: 190, width: 700 },
    title: { room: 620, line: 680 },
    frame: (width, height) => rules(width, 0, height - 2),
  },
};

export const ARC_PAIR = { opening: pairOpening(OPENING), results: pairResults(RESULTS) };
