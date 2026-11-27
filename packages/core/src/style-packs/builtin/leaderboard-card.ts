import {
  BOARD_VARS,
  ORDER_PARAM,
  SHORT_NAME,
  boardRoot,
  rowsParam,
  valueColumn,
} from './leaderboard-shared.ts';
import type { StyleNode } from '../types.ts';
import { builtinManifest, cornerMarks, themeLabel } from './shared.ts';

/** The cards' heights (the live one is taller by `liveExtra`), the gap, the margins, pixels. */
const CARD = { height: 58, liveExtra: 14, gap: 8, padding: 16, inset: 6 } as const;

// The expressions of a card, written once: they read the card's own item and place. How far the
// card steps in (none without a live card), its width and its height (the live card is taller),
// the side of its grade square and where that starts on the left of its text.
const STEP = '(var(--liveAt) == null ? 0 : abs(index - var(--liveAt)) * var(--stagger))';
const WIDTH = `box.width - ${STEP}`;
const HEIGHT = `var(--cardHeight) + (item.live ? ${CARD.liveExtra} : 0)`;
const SIDE = `(${HEIGHT}) - 2 * (item.live ? 7 : ${CARD.inset})`;
const MIDDLE = `(${HEIGHT}) / 2`;
const TEXT_X = `${CARD.inset} + (${SIDE}) + 14`;

/** The card's text in the numbers font (the grade, the name and the value). */
function numbers(
  id: string,
  text: string,
  size: string,
  props: Record<string, unknown>,
): StyleNode {
  return {
    type: 'text',
    id,
    text,
    valign: 'middle',
    font: 'theme.numbers',
    size,
    weight: 600,
    ...props,
  };
}

/**
 * The leaderboard as a stack of cards, each with the grade in a square, the name, the rank and
 * accuracy, and the pp (or score). The live card is larger, in the `fill` colour, outlined and
 * framed in the accent; the others step in from the left by `stagger` pixels for every card
 * between them and it, so the stack points at the play.
 */
export const LEADERBOARD_CARD = builtinManifest({
  styleId: 'leaderboard.card',
  type: 'leaderboard',
  name: 'Showcase cards',
  description: 'The leaderboard as cards, the play being shown larger and framed.',
  box: { width: 420, height: 420 },
  place: { x: 24, y: 290 },
  params: [
    rowsParam(6, 8, 'Cards'),
    ORDER_PARAM,
    {
      key: 'stagger',
      kind: 'number',
      label: 'Stagger',
      default: 18,
      min: 0,
      max: 40,
      step: 1,
      unit: 'px',
    },
    { key: 'fill', kind: 'colour', label: 'Live card colour', default: '#232328' },
  ],
  vars: {
    ...BOARD_VARS,
    // n cards fit the box: one of them taller, n - 1 gaps.
    cardHeight: `min(${CARD.height}, (box.height - ${CARD.liveExtra} - (var(--rows) - 1) * ${CARD.gap}) / var(--rows))`,
    // Where the live card is among the cards shown; none without one.
    liveAt: "indexOf(var(--shown), 'live')",
  },
  root: boardRoot([
    {
      type: 'repeat',
      id: 'cards',
      each: 'var(--shown)',
      max: 8,
      item: {
        type: 'group',
        id: 'card',
        x: STEP,
        // The cards below the live one are lower by what it is taller.
        y: `index * (var(--cardHeight) + ${CARD.gap}) + (var(--liveAt) != null and index > var(--liveAt) ? ${CARD.liveExtra} : 0)`,
        width: WIDTH,
        height: HEIGHT,
        children: [
          {
            type: 'rect',
            id: 'plate-fill',
            x: 0.5,
            y: 0.5,
            width: `${WIDTH} - 1`,
            height: `${HEIGHT} - 1`,
            radius: 3,
            fill: 'item.live ? alpha(var(--fill), theme.surfaceAlpha) : theme.surface',
          },
          {
            // Radius 3.5 so that the rule, drawn half a pixel inside the box, runs on a 3 px corner.
            type: 'rect',
            id: 'plate-rule',
            width: WIDTH,
            height: HEIGHT,
            radius: 3.5,
            stroke: { width: 1, colour: 'item.live ? theme.accent : theme.border' },
          },
          {
            type: 'group',
            id: 'frame',
            visible: 'item.live',
            children: cornerMarks({
              width: WIDTH,
              height: HEIGHT,
              length: 16,
              stroke: 3,
              colour: 'theme.accent',
            }),
          },
          {
            type: 'rect',
            id: 'grade-fill',
            x: CARD.inset + 0.5,
            y: `((${HEIGHT}) - (${SIDE})) / 2 + 0.5`,
            width: `(${SIDE}) - 1`,
            height: `(${SIDE}) - 1`,
            radius: 2,
            fill: 'theme.surfaceSolid',
          },
          {
            type: 'rect',
            id: 'grade-rule',
            x: CARD.inset,
            y: `((${HEIGHT}) - (${SIDE})) / 2`,
            width: SIDE,
            height: SIDE,
            radius: 2.5,
            stroke: { width: 1, colour: 'theme.border' },
          },
          numbers('grade', '{item.grade}', 'item.live ? 34 : 26', {
            x: `${CARD.inset} + (${SIDE}) / 2`,
            y: MIDDLE,
            align: 'center',
            colour: '#ffffff',
            tint: 'item.grade.colour',
          }),
          numbers('name', SHORT_NAME, 'item.live ? 24 : 19', {
            x: TEXT_X,
            y: `${MIDDLE} - 9`,
            colour: 'theme.text',
          }),
          {
            ...themeLabel({
              id: 'detail',
              text: "{item.rank == null ? '—' : '#' + item.rank.text} · {item.accuracy.text}%",
              y: `${MIDDLE} + 13`,
              size: 12,
            }),
            x: TEXT_X,
          },
          valueColumn({
            right: `${WIDTH} - ${CARD.padding}`,
            gap: 3,
            value: numbers('value', '', 'item.live ? 28 : 20', { y: MIDDLE, colour: 'theme.text' }),
            unit: themeLabel({ id: 'unit', text: 'PP', y: `${MIDDLE} + 3`, size: 11 }),
          }),
        ],
      },
    },
  ]),
});
