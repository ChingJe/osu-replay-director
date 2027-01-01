/** Hairline's cards of two plays: no plates, thin lines, the leader's figure larger and in the accent. */

import { SCORED, leads } from '../../sets/pair/compare-vars.ts';
import type { Side } from '../../sets/pair/compare-vars.ts';
import type { StyleNode } from '../../../types.ts';
import { ACCENT, num } from '../expr.ts';
import type { Timing } from '../motion.ts';
import { cardText } from '../parts/index.ts';
import type { PartContext } from '../parts/index.ts';
import { DANGER, gradeDisc, gradeLetter } from '../vertical/results-parts.ts';
import { APART, countedDifference, LEVEL, playFailed } from './compared.ts';
import { figureContent } from './figure.ts';
import { pairOpening } from './opening.ts';
import { entering } from './parts.ts';
import { pairResults } from './results.ts';
import type { FigureSpec, MarkedValue, PairOpeningLook, PairResultsLook } from './style.ts';

const QUIET = 'theme.muted';
const RULE = 'alpha(theme.text, 0.45)';
const FAINT = 'alpha(theme.text, 0.2)';

const OPENING: PairOpeningLook = {
  bannerShade: { title: 0.32, lines: 0.46 },
  // The banner's line over the picture, and this one as bright.
  footRule: 'theme.text',
  quiet: QUIET,
  nameWeight: 400,
  balancedTitle: true,
  separator: {
    width: 2,
    draw: (id, height) => ({
      type: 'rect',
      id,
      y: height / 2 - 18,
      width: 2,
      height: 36,
      fill: RULE,
    }),
  },
  divider: { width: 3, fill: 'theme.text' },
};

/** A thin ring round the picture with a fainter one outside; the leader's are in the accent. */
function grade(context: PartContext, side: Side, size: number): StyleNode[] {
  const radius = size / 2;
  const inner = Math.round(radius * 0.9);
  const ring = (id: string, at: number, width: number | string, colour: string): StyleNode => ({
    type: 'ellipse',
    id,
    x: at,
    y: at,
    width: size - 2 * at,
    height: size - 2 * at,
    stroke: { width, colour, align: 'center' },
  });
  return [
    ring('grade-outer', 1, 2, `${leads(side)} ? alpha(${ACCENT}, 0.55) : alpha(theme.text, 0.4)`),
    gradeDisc(radius - inner, inner),
    ring(
      'grade-ring',
      radius - inner,
      `${leads(side)} ? 4 : 2`,
      `${playFailed(side)} ? ${DANGER} : ${leads(side)} ? ${ACCENT} : alpha(theme.text, 0.7)`,
    ),
    gradeLetter(context, {
      x: radius,
      y: radius,
      size: Math.round(size * 0.62),
      ssSize: Math.round(size * 0.47),
    }),
  ];
}

/** How large each figure is beside the size of one figure: the leader's, level ones, the other. */
const SHARE = { leader: 1.08, level: 0.95, behind: 0.84 } as const;

/** No plate: the leader's figure is the larger and in the accent, and both stand on one line. */
function figureBlock(context: PartContext, side: Side, spec: FigureSpec): StyleNode[] {
  const plate = leads(side);
  // Both are variables of the pack: written out where they are used, the size is too long.
  const base = context.tests.use(spec.size);
  const share = context.tests.named(
    'share',
    `${plate} ? ${SHARE.leader} : ${LEVEL} ? ${SHARE.level} : ${SHARE.behind}`,
  );
  const largest = `${base} * ${SHARE.leader}`;
  const under = `${SCORED} or ${playFailed(side)}`;
  return figureContent(
    context,
    side,
    { ...spec, size: `${base} * ${share}` },
    {
      // A play that failed is already dimmed: its figure is not greyed as well.
      ink: `${plate} ? ${ACCENT} : ${LEVEL} or ${playFailed(side)} ? theme.text : ${QUIET}`,
      soft: `${playFailed(side)} ? theme.text : ${QUIET}`,
      sub: QUIET,
      lead: ACCENT,
      leadFont: 'display',
      baselineSize: `(${under} ? min(${num(spec.height * 0.52)}, ${largest}) : ${largest})`,
    },
  );
}

/** Where the rule the two figures stand on lies, and the middle of the difference under it. */
const ON = { x: 450, y: 445, width: 1020, difference: 510 } as const;

/** A long rule under the figures, and the difference under it in the display face. */
function onRule(context: PartContext, counting: Timing): StyleNode[] {
  const { motions } = context;
  const difference = countedDifference(context.tests, motions.progress(counting), ' pp');
  const grown = motions.progress({ delay: 700, duration: 520 });
  return [
    {
      type: 'rect',
      id: 'middle-rule',
      x: `${ON.x + ON.width / 2} - ${ON.width / 2} * ${grown}`,
      y: ON.y - 1,
      width: `${ON.width} * ${grown}`,
      height: 2,
      fill: RULE,
    },
    entering(
      'middle-difference',
      { x: 0, y: 0 },
      { visible: APART, opacity: motions.progress({ delay: 700, duration: 300 }) },
      [
        cardText(context, {
          id: 'difference',
          text: difference.text,
          x: 960,
          y: ON.difference,
          align: 'center',
          valign: 'middle',
          size: 58,
          weight: 400,
          colour: `var(--leader) == 'none' ? theme.text : ${ACCENT}`,
          font: 'display',
          extra: { textEdge: 'cap', opacity: difference.opacity },
        }),
      ],
    ),
  ];
}

const underline = (_: PartContext, value: MarkedValue): StyleNode[] => [
  {
    type: 'rect',
    id: value.id,
    visible: value.visible,
    y: value.reach + 23,
    width: '100%',
    height: 3,
    fill: ACCENT,
    opacity: value.opacity,
  },
];

/** The lines over and under the table. */
const between = (width: number, height: number): StyleNode[] => [
  { type: 'rect', id: 'table-top', y: -1, width, height: 2, fill: RULE },
  { type: 'rect', id: 'table-bottom', y: height - 1, width, height: 2, fill: RULE },
];

const RESULTS: PairResultsLook = {
  quiet: QUIET,
  nameWeight: 400,
  balancedTitle: true,
  labelWeight: 500,
  value: { strong: 500, weak: 300, mark: underline },
  grade,
  figure: figureBlock,
  wide: {
    gradeY: 355,
    figureY: 275,
    difference: onRule,
    table: between,
    rowRule: { height: 1, fill: FAINT },
    creditCaption: true,
  },
  tall: {
    head: { width: 680, height: 130 },
    grade: { x: 190, size: 164 },
    figure: { x: 378, width: 502 },
    table: { x: 200, width: 680 },
    title: { room: 620, line: 680 },
    // The display face makes a taller title: a little less between the parts keeps the credit in.
    space:
      '(scene.finalTag ? (var(--many) ? 19 : 26) : var(--many) ? 30 : 39) - (var(--mapperBelow) ? 7 : 0)',
    labelSpacing: 0.02,
    plates: {
      title: () => [
        { type: 'rect', id: 'title-rule', x: 200, y: '100%', width: 680, height: 2, fill: RULE },
      ],
      head: () => [],
    },
    frame: between,
  },
};

export const HAIRLINE_PAIR = { opening: pairOpening(OPENING), results: pairResults(RESULTS) };
