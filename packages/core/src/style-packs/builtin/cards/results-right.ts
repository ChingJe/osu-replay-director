/**
 * The grade and the right column of the results card: the grade in its frame with the mods on
 * its lower edge, and the score, the combo, the pp (or FAILED), the accuracy and the counts of
 * the judgements, with the pp source in the corner and the credit line in the opposite one.
 */

import type { StyleNode } from '../../types.ts';
import { ACCENT, fitSize, lengthOf, inkOn, num } from './expr.ts';
import { lookFigures } from './look-faces.ts';
import {
  cardText,
  drawsGems,
  gemLabel,
  gradeFrame,
  judgementCells,
  label,
  labelSide,
  modChips,
  PLAIN,
  placed,
} from './parts/index.ts';
import type { PartContext } from './parts/index.ts';
import { whenFlat, whenGem } from '../gem-draw.ts';

const DANGER = 'theme.judgement.miss';
const RIGHT_X = 1490;
const SCORE_Y = 312;
/** The tag's bottom edge is at 300, over the score's label. */
const FINAL_TAG_Y = 272;
/** The right margin of the card. */
const CARD_MARGIN = 1840;
/** The size of the pp label. */
const PP_SIZE = 48;

/** The grade in its frame, and the mods on the lower edge of it. */
export function gradeBlock(context: PartContext): StyleNode[] {
  const { motions } = context;
  const radius = 286;
  return [
    ...gradeFrame(context, {
      id: 'grade',
      cx: 1150,
      cy: 600,
      radius,
      circle: { delay: 220, duration: 560 },
      letter: { delay: 760, duration: 420 },
    }),
    placed(
      'grade-mods',
      { x: 1150 - 300, y: 600 + radius - 38, width: 600, height: 56 },
      modChips(context, {
        id: 'result-mods',
        size: 40,
        width: 600,
        align: 'center',
        // The chips stand on the grade's ring, whose line must not run through them.
        backing: 'theme.surfaceSolid',
      }),
      { visible: 'var(--showMods)', motion: motions.from(0, 20, { delay: 1080, duration: 320 }) },
    ),
  ];
}

/** That the numbers are those of the whole play, on a card shown while it still goes on. */
function finalTag(context: PartContext): StyleNode {
  return label(context, {
    id: 'final-tag',
    value: "'Final result'",
    size: 20,
    weight: 800,
    fill: 'theme.surfaceSolid',
    ink: 'theme.text',
    caption: true,
    quiet: true,
  });
}

/** The right column: the score, the combo, the pp, the accuracy and the judgements. */
export function rightColumn(context: PartContext): StyleNode {
  const { paper } = context.tokens;
  const { motions } = context;
  const count = (expression: string, delay: number): string =>
    motions.count(expression, { delay, duration: 1200 });
  const enter = (delay: number): Record<string, unknown> =>
    motions.from(40, 0, { delay, duration: 420 });
  const ppLabel = (
    id: string,
    value: string,
    fill: string,
    visible: string,
    sizer?: string,
    printedInk?: { readonly fill: string; readonly off: number },
    ink: string = inkOn(fill),
  ): StyleNode => ({
    ...label(context, {
      id,
      value,
      size: PP_SIZE,
      weight: 900,
      font: 'numbers',
      fill,
      ink,
      height: 1.32,
      big: true,
      ...(sizer === undefined ? {} : { sizer }),
      ...(printedInk === undefined ? {} : { printedInk }),
    }),
    visible,
  });
  const ppShown = 'play.failedAt == null and play.pp != null';
  const ppCounting = `countUp(play.pp.text, ${motions.progress({ delay: 620, duration: 1200 })})`;
  const ppInk = context.tokens.inks.pp ?? inkOn(ACCENT);
  const ppFlat = ppLabel(
    'pp-label',
    ppCounting,
    ACCENT,
    ppShown,
    'play.pp.text',
    paper.kind === 'none' ? undefined : { fill: paper.secondInk, off: paper.results.ppLabel.off },
    ppInk,
  );
  const ppNodes = drawsGems(context.tokens)
    ? [
        whenFlat(ppFlat),
        whenGem({
          ...gemLabel(context, {
            id: 'pp-gem',
            value: ppCounting,
            size: PP_SIZE,
            weight: 900,
            font: 'numbers',
            fill: ACCENT,
            ink: ppInk,
            height: 1.32,
            big: true,
            sizer: 'play.pp.text',
          }),
          visible: ppShown,
        }),
      ]
    : [ppFlat];
  // The two halves of the combo line share the column's width.
  const comboSize = fitSize(40, 360, {
    widths: lookFigures(context.tokens),
    lengths: [lengthOf('play.maxCombo.text'), lengthOf('beatmap.maxCombo.text')],
    // "/ " at the widest digit; the room is the column less the 10 px gap between the texts.
    line: { chars: 2 },
  });
  // The FC pp stands after the pp label in the same line and must end at the card's margin: what
  // the label leaves of the column, the label's width estimated like a figure's plus its plate.
  const ppLength = lengthOf('play.pp.text');
  const { digit, comma } = lookFigures(context.tokens);
  const ppLabelWidth = `((${ppLength} * ${num(digit)} - floor(${ppLength} / 7) * ${num(digit - comma)}) * ${PP_SIZE} + ${2 * labelSide(context, { size: PP_SIZE, big: true })})`;
  const trail = context.tokens.results.ppTrail;
  const fcRoom = `${num(CARD_MARGIN - RIGHT_X - trail.gap)} - ${ppLabelWidth}`;
  // The full-combo pp: after the label, or, for a pp too wide to leave it room, under the label.
  const wide =
    context.tokens.fcBelow === undefined ? null : `${ppLength} > ${context.tokens.fcBelow}`;
  const fullCombo = (id: string, at: { y: number; beside: boolean }): StyleNode =>
    cardText(context, {
      id,
      visible: `play.failedAt == null and not play.auto and play.pp != null${
        wide === null ? '' : at.beside ? ` and not (${wide})` : ` and (${wide})`
      }`,
      text: "{play.fcPp != null and play.fcPp > play.pp ? 'FC ' + play.fcPp.text : 'FC'}",
      y: at.y,
      size: trail.size,
      weight: 700,
      colour: 'theme.muted',
      onPicture: PLAIN.muted,
      extra: { maxWidth: at.beside ? fcRoom : CARD_MARGIN - RIGHT_X, shrink: 'both' },
    });
  return placed('right', { x: 0, y: 0 }, [
    placed('final-tag-at', { x: RIGHT_X, y: FINAL_TAG_Y }, [finalTag(context)], {
      visible: 'scene.finalTag',
      motion: enter(420),
    }),
    placed(
      'score-block',
      { x: RIGHT_X, y: SCORE_Y },
      [
        label(context, {
          id: 'score-tag',
          value: "'Score'",
          size: 22,
          weight: 800,
          fill: context.tokens.inks.scoreTag.fill,
          ink: context.tokens.inks.scoreTag.ink,
          caption: true,
          scoreTag: true,
          ...(paper.kind === 'none'
            ? {}
            : { printedInk: { fill: paper.secondInk, off: paper.results.scoreTag.off } }),
        }),
        cardText(context, {
          id: 'score',
          text: count('play.score.text', 420),
          y: 40,
          // The column ends at the card's edge; a score of ten digits would run over it.
          size: fitSize(64, 400, {
            widths: lookFigures(context.tokens),
            lengths: [lengthOf('play.score.text')],
          }),
          evenFit: 400,
          weight: 900,
          colour: 'theme.text',
          onPicture: PLAIN.ink,
          font: 'numbers',
        }),
      ],
      { motion: enter(420) },
    ),
    placed(
      'combo-row',
      { x: RIGHT_X, y: 444, width: 400, height: 50 },
      [
        {
          type: 'group',
          id: 'combo-line',
          x: 0,
          y: 0,
          width: 0,
          height: 0,
          layout: { direction: 'row', gap: 10 },
          children: [
            cardText(context, {
              id: 'combo',
              text: count('play.maxCombo.text', 520),
              size: comboSize,
              weight: 900,
              colour: 'theme.text',
              onPicture: PLAIN.ink,
              font: 'numbers',
            }),
            cardText(context, {
              id: 'combo-full',
              text: '/ {beatmap.maxCombo.text}',
              size: comboSize,
              weight: 900,
              colour: 'theme.muted',
              onPicture: PLAIN.muted,
              font: 'numbers',
            }),
          ],
        },
      ],
      { motion: enter(520) },
    ),
    placed(
      'pp-row',
      { x: RIGHT_X, y: 512 },
      [
        ...(wide === null
          ? []
          : [fullCombo('pp-fc-below', { y: Math.round(PP_SIZE * 1.32) + 2, beside: false })]),
        {
          type: 'group',
          id: 'pp-line',
          x: 0,
          y: 0,
          width: 0,
          height: 0,
          layout: { direction: 'row', gap: trail.gap },
          children: [
            ...ppNodes,
            ppLabel('failed-label', "'FAILED'", DANGER, 'play.failedAt != null'),
            fullCombo('pp-fc', { y: 10, beside: true }),
            cardText(context, {
              id: 'pp-ss',
              visible: 'play.auto and play.pp != null',
              text: 'SS pp',
              y: 10,
              size: trail.size,
              weight: 700,
              colour: 'theme.muted',
              onPicture: PLAIN.muted,
            }),
            cardText(context, {
              id: 'failed-at',
              visible: 'play.failedAt != null',
              text: 'at {play.failedAt.text}',
              y: 10,
              size: trail.size,
              weight: 700,
              colour: 'theme.muted',
              onPicture: PLAIN.muted,
            }),
          ],
        },
      ],
      { motion: enter(620) },
    ),
    placed(
      'accuracy-row',
      { x: RIGHT_X, y: 610 },
      [
        cardText(context, {
          id: 'accuracy',
          text: count('play.accuracy.text', 720),
          size: 58,
          weight: 900,
          colour: 'theme.text',
          onPicture: PLAIN.ink,
          font: 'numbers',
        }),
      ],
      { motion: enter(720) },
    ),
    placed('counts-at', { x: RIGHT_X, y: 708 }, [
      judgementCells(context, {
        id: 'counts',
        width: 400,
        height: 84,
        gap: 8,
        enter: { delay: 880, duration: 320, step: 80 },
      }),
    ]),
    cardText(context, {
      id: 'source',
      visible: 'var(--ppSource) and play.pp != null',
      text: 'pp · {play.calculator.text}',
      x: 1840,
      y: 1004,
      align: 'right',
      size: 18,
      weight: 700,
      colour: 'theme.muted',
      onPicture: PLAIN.muted,
      flat: true,
      caption: context.tokens.plainFooter !== true,
      extra: { opacity: motions.progress({ delay: 1600, duration: 600 }) },
    }),
    // The source line's twin on the left: the same row, size, colour and fade.
    cardText(context, {
      id: 'credit',
      visible: 'var(--credit)',
      text: 'made with osu-replay-director',
      x: 80,
      y: 1004,
      align: 'left',
      size: 18,
      weight: 700,
      colour: 'theme.muted',
      onPicture: PLAIN.muted,
      flat: true,
      caption: context.tokens.plainFooter !== true,
      extra: { opacity: motions.progress({ delay: 1600, duration: 600 }) },
    }),
  ]);
}
