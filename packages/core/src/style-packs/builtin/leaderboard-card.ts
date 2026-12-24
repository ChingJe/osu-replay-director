import {
  FIXED_TOP,
  FOLLOW_DECLARATION,
  FOLLOW_PARAMS,
  breakDots,
  followWindow,
} from './leaderboard-follow.ts';
import {
  BOARD_VARS,
  ORDER_PARAM,
  ROW_MODS_SHOWN,
  SIZE_PARAM,
  FULL_SIZE_CHARACTERS,
  NAME_MIN_SHRINK,
  TEXT_GAP,
  NAME_TEXT,
  boardRoot,
  endsBefore,
  rowsParam,
  valueColumn,
  valueLimit,
} from './leaderboard-shared.ts';
import type { StyleNode } from '../types.ts';
import { SHOW_MODS_PARAM, builtinManifest, cornerMarks, onChip, themeLabel } from './shared.ts';
import { modIconsGroup } from './sets/mod-icons.ts';

/** The sizes of a card's texts that is not the play's, px, and the gap between a value and its unit. */
const TEXT_SIZE = { name: 19, value: 20, unit: 11, unitGap: 3 } as const;
/**
 * What the room of a card's texts is reckoned from, in em of a text's size or in letters: a
 * letter of the widest face, the widest glyph of a name, the name a card keeps room for beside
 * its value (its letters and the least share of its size it is drawn at there) and the longest
 * name a card can hold.
 */
const ROOM = {
  letter: 0.6,
  widestGlyph: 1,
  nearLetters: 8,
  nearLeast: 0.6,
  longestLetters: 15,
} as const;

/** The room of the name kept beside a value. */
const NAME_ROOM = Math.ceil(ROOM.nearLetters * ROOM.letter * TEXT_SIZE.name * ROOM.nearLeast);
/** The room of the `PP` after a value, with its gap. */
const UNIT_ROOM = Math.ceil(2 * 0.76 * TEXT_SIZE.unit) + TEXT_SIZE.unitGap;
/**
 * What a card's value leaves of its room to the texts beside it, as an expression of pixels: the
 * gap and the width of a name of `ROOM.nearLetters` letters at its least size; and, when the pp is
 * shown, the room of its unit (the `PP` and its gap). A value wider than the rest of the room is
 * shrunk to it.
 */
const VALUE_RESERVE = `${TEXT_GAP + NAME_ROOM} + (var(--byPp) ? ${UNIT_ROOM} : 0)`;

/**
 * The room a card keeps at the least, so that its texts never run into each other: the longest
 * name at its least size, the gap, the unit when the pp is shown and a value of the longest that
 * is drawn at its size, at half of it. A card does not step in further than that.
 */
const VALUE_LEAST = Math.ceil(FULL_SIZE_CHARACTERS * ROOM.letter * TEXT_SIZE.value * 0.5);
const LONGEST_NAME_ROOM = Math.ceil(
  ROOM.longestLetters * ROOM.widestGlyph * TEXT_SIZE.name * NAME_MIN_SHRINK,
);
const LEAST_ROOM = `${TEXT_GAP + LONGEST_NAME_ROOM + VALUE_LEAST} + (var(--byPp) ? ${UNIT_ROOM} : 0)`;

/** The cards' heights (the live one is taller by `liveExtra`), the gap, the margins, pixels. */
const CARD = { height: 58, liveExtra: 14, gap: 8, padding: 16, inset: 6 } as const;

// The expressions of a card, written once: they read the card's own item and place. `step` is how
// far the card steps in (it is where the two lists of cards differ: the first cards of the list
// count the cards from the play's card, the window measures the places it stands at). The card's
// width and its height (the live card is taller), the side of its grade square and where that
// starts on the left of its text.
const HEIGHT = `var(--cardHeight) + (item.live ? ${CARD.liveExtra} : 0)`;
const SIDE = `(${HEIGHT}) - 2 * (item.live ? 7 : ${CARD.inset})`;
const MIDDLE = `(${HEIGHT}) / 2`;
const TEXT_X = `${CARD.inset} + (${SIDE}) + 14`;

/** How far a card can step in at most: the room it has less the room it keeps at the least (`LEAST_ROOM`). */
const STEP_LIMIT = `max(0, var(--roomPlain) - (${LEAST_ROOM}))`;

/**
 * How far a card of the first rows steps in: by the cards between it and the play's card, none
 * without a live card, and never past `STEP_LIMIT`.
 */
const STEP = `min(${STEP_LIMIT}, var(--liveAt) == null ? 0 : abs(index - var(--liveAt)) * var(--stagger))`;

/**
 * How far a card of the window steps in: by the places between it and the play's card, and never
 * past `STEP_LIMIT`.
 */
const WINDOW_STEP = `min(${STEP_LIMIT}, abs(item.slot - follow.liveSlot) * var(--stagger))`;

/**
 * The texts' room in a card, from where they start to the card's padding: the live card does not
 * step in; a card that steps in by `step` has that much less. The part of it that does not depend
 * on the card's own place is in two variables, one for each height of card.
 */
const textRoom = (step: string): string =>
  `(item.live ? var(--roomLive) : var(--roomPlain) - ${step})`;

/** The rank and accuracy of a card's second line, as written. */
const DETAIL = "{item.rank == null ? '—' : '#' + item.rank.text} · {item.accuracy.text}%";

/**
 * The icons of a card's mods after its rank and accuracy (the clip chose a skin for them): `height`
 * high, `gap` after the text, in a column of `width`, laid over each other past it.
 */
const DETAIL_ICONS = { height: 13, gap: 6, width: 72 } as const;

/** The second line's text: the rank and accuracy, then the mods when they are written. */
function detailText(id: string, text: string): StyleNode {
  return {
    ...themeLabel({ id, text, y: `${MIDDLE} + 13`, size: 12, fitsSpacing: true }),
    x: TEXT_X,
    // The rank and accuracy give way to the value like the name does.
    ...endsBefore('value'),
  };
}

/**
 * The second line when the card's mods are icons: the rank and accuracy, then the icons, in a row;
 * the text gives way to the value with the icons' column taken off its room.
 */
function detailWithIcons(): StyleNode {
  return {
    type: 'group',
    id: 'detail-icons',
    visible: `${ROW_MODS_SHOWN} and item.hasModIcons`,
    x: TEXT_X,
    layout: { direction: 'row', gap: DETAIL_ICONS.gap },
    children: [
      { ...detailText('detail-line', DETAIL), x: 0, onChip: ON_LIVE_CARD },
      modIconsGroup({
        x: 0,
        y: `${MIDDLE} + 13 - ${DETAIL_ICONS.height / 2}`,
        column: DETAIL_ICONS.width,
        height: DETAIL_ICONS.height,
        iconHeight: DETAIL_ICONS.height,
        visible: 'true',
        badge: {
          fill: 'alpha(theme.text, 0.18)',
          text: (spec) => ({
            type: 'text',
            id: spec.id,
            text: spec.text,
            x: spec.x,
            y: spec.y,
            align: 'center',
            valign: 'middle',
            font: 'theme.numbers',
            size: 9,
            weight: 800,
            maxWidth: spec.maxWidth,
            shrink: 'both',
            colour: 'theme.text',
            // The icons' list cannot tell the play's card: a badge counts as a plate on every one.
            onChip: true,
          }),
        },
      }),
    ],
  };
}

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

/** The play's card is in the style's own `fill`; the others are in the theme's surface. */
const ON_LIVE_CARD = 'item.live';

/** What a card holds, for cards that step in by `step`: the plate, the grade, the texts and the value. */
function cardChildren(step: string): StyleNode[] {
  const width = `box.width - ${step}`;
  return [
    {
      type: 'rect',
      id: 'plate-fill',
      x: 0.5,
      y: 0.5,
      width: `${width} - 1`,
      height: `${HEIGHT} - 1`,
      radius: 3,
      fill: 'item.live ? alpha(var(--fill), theme.surfaceAlpha) : theme.surface',
    },
    {
      // Radius 3.5 so that the rule, drawn half a pixel inside the box, runs on a 3 px corner.
      type: 'rect',
      id: 'plate-rule',
      width: width,
      height: HEIGHT,
      radius: 3.5,
      stroke: { width: 1, colour: 'item.live ? theme.accent : theme.border' },
    },
    {
      type: 'group',
      id: 'frame',
      visible: 'item.live',
      children: cornerMarks({
        width: width,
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
    numbers('name', NAME_TEXT, `item.live ? 24 : ${TEXT_SIZE.name}`, {
      x: TEXT_X,
      y: `${MIDDLE} - 9`,
      colour: 'theme.text',
      onChip: ON_LIVE_CARD,
      // Ends before the value, never cut.
      ...endsBefore('value'),
    }),
    // The rank and accuracy, and the mods written after them (`Show mods`) unless they are icons.
    {
      ...detailText(
        'detail',
        `${DETAIL}{${ROW_MODS_SHOWN} and item.hasModIcons != true ? ' · ' + item.mods : ''}`,
      ),
      onChip: ON_LIVE_CARD,
      visible: `not (${ROW_MODS_SHOWN} and item.hasModIcons == true)`,
      // Many mods are cut at the end once the line is as small as it is drawn.
      maxWidth: 'box.width',
      overflow: 'ellipsis',
    },
    detailWithIcons(),
    onChip(
      valueColumn({
        right: `${width} - ${CARD.padding}`,
        gap: TEXT_SIZE.unitGap,
        maxWidth: valueLimit(textRoom(step), VALUE_RESERVE),
        value: numbers('value', '', `item.live ? 28 : ${TEXT_SIZE.value}`, {
          y: MIDDLE,
          colour: 'theme.text',
        }),
        unit: themeLabel({ id: 'unit', text: 'PP', y: `${MIDDLE} + 3`, size: TEXT_SIZE.unit }),
      }),
      ON_LIVE_CARD,
    ),
  ];
}

/**
 * The leaderboard as a stack of cards, each with the grade in a square, the name, the rank and
 * accuracy (and the mods after them, `Show mods`), and the pp (or score). The live card is larger,
 * in the `fill` colour, outlined and framed in the accent; the others step in from the left by
 * `stagger` pixels for every card between them and it, so the stack points at the play.
 */
export const LEADERBOARD_CARD = builtinManifest({
  styleId: 'leaderboard.card',
  type: 'leaderboard',
  follow: FOLLOW_DECLARATION,
  name: 'Showcase cards',
  description: 'The leaderboard as cards, the play being shown larger and framed.',
  box: { width: 420, height: 420 },
  place: { x: 24, y: 290 },
  params: [
    rowsParam(6, 8, 'Cards'),
    ORDER_PARAM,
    SIZE_PARAM,
    ...FOLLOW_PARAMS,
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
    SHOW_MODS_PARAM,
  ],
  vars: {
    ...BOARD_VARS,
    // n cards fit the box: one of them taller, n - 1 gaps.
    cardHeight: `min(${CARD.height}, (box.height - ${CARD.liveExtra} - (var(--rows) - 1) * ${CARD.gap}) / var(--rows))`,
    // The texts' room in the live card (which does not step in) and in a card that is not live,
    // before the step: from where the texts start to the padding.
    roomLive: `box.width - ${CARD.padding} - (${CARD.inset} + var(--cardHeight) + 14)`,
    roomPlain: `box.width - ${CARD.padding} - (${CARD.inset} + var(--cardHeight) - 2 * ${CARD.inset} + 14)`,
    // Where the live card is among the cards shown; none without one.
    liveAt: "indexOf(var(--shown), 'live')",
  },
  root: boardRoot([
    {
      type: 'repeat',
      id: 'cards',
      visible: FIXED_TOP,
      each: 'var(--shown)',
      max: 8,
      item: {
        type: 'group',
        id: 'card',
        x: STEP,
        // The cards below the live one are lower by what it is taller.
        y: `index * (var(--cardHeight) + ${CARD.gap}) + (var(--liveAt) != null and index > var(--liveAt) ? ${CARD.liveExtra} : 0)`,
        width: `box.width - ${STEP}`,
        height: HEIGHT,
        children: cardChildren(STEP),
      },
    },
    followWindow({
      window: {
        width: 'box.width',
        height: `follow.height * (var(--cardHeight) + ${CARD.gap}) - ${CARD.gap} + ${CARD.liveExtra}`,
      },
      row: {
        x: WINDOW_STEP,
        // The cards below the play's card are lower by what it is taller; the card passing it
        // moves down as it passes.
        y: `item.slot * (var(--cardHeight) + ${CARD.gap}) + ${CARD.liveExtra} * clamp(item.slot - follow.liveSlot, 0, 1)`,
        width: `box.width - ${WINDOW_STEP}`,
        height: HEIGHT,
      },
      rowChildren: cardChildren(WINDOW_STEP),
      // The break stands in the middle of the card it takes the place of, above the play's card.
      dots: breakDots({
        left: 0,
        top: `follow.gap.slot * (var(--cardHeight) + ${CARD.gap})`,
        width: 'box.width',
        height: 'var(--cardHeight)',
        x: '(box.width + abs(follow.gap.slot - follow.liveSlot) * var(--stagger)) / 2',
        colour: 'theme.muted',
      }),
    }),
  ]),
});
