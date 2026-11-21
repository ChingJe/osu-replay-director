/**
 * The pills of the beatmap cards: the star rating on a pill of its own colour, and the mods as a
 * row of badges coloured by kind. Each pill is a group that hugs its text, so that it is as wide
 * as the text needs and the pills of a row follow each other by the width they got.
 */

import { STYLE_PACK_LIMITS } from '../../limits.ts';
import { writtenText } from './card-expression.ts';
import type { CardElement } from './card-spec.ts';
import { textNode } from './card-text.ts';
import type { StyleNode } from '../../types.ts';

/** What a pill adds to the pack: its nodes, and the variables they read. */
export interface PillParts {
  readonly nodes: StyleNode[];
  readonly vars: Record<string, string>;
}

/**
 * A text on a pill: centred on its own point, which is how the cards always set the text of a
 * pill (PixiJS's centred anchor sits a text a little left of where a left-aligned one would stand
 * when its width is not a whole number of pixels, and the pixels of the cards show it).
 */
function centredText(spec: {
  id: string;
  text: string;
  y: number;
  size: number;
  weight: number;
  colour: string;
  font?: 'display' | 'body' | 'numbers';
  fit?: number;
  extra?: Readonly<Record<string, unknown>>;
}): StyleNode {
  return textNode({ ...spec, x: 0, align: 'center', valign: 'middle', flat: true });
}

/** A node as large as the element's box, which is what a card closes up around. */
function boxNode(key: string, element: CardElement): StyleNode {
  const { width, height } = element.rect;
  return { type: 'rect', id: `${key}box`, x: 0, y: 0, width, height };
}

/**
 * The text on a pill in the star rating's colour. The pill is the text's width and 0.6 sizes
 * either side, no wider than the element's box; a text longer than that is shrunk to the box
 * less 0.6 sizes and stays in the middle of the pill.
 */
export function starsPillParts(element: CardElement, key: string): PillParts {
  const { rect, style } = element;
  if (style.align !== 'left') throw new RangeError(`The pill ${element.id} stands at the left`);
  const side = style.size * 0.6;
  const pill: StyleNode = {
    type: 'group',
    id: `${key}pill`,
    hug: true,
    padding: [0, side, 0, side],
    maxWidth: rect.width,
    centerX: true,
    children: [
      {
        type: 'rect',
        id: `${key}plate`,
        width: '100%',
        height: '100%',
        radius: rect.height / 2,
        fill: 'beatmap.stars.colour',
      },
      // Holds the height of the pill, which the text alone would not.
      { type: 'rect', id: `${key}rule`, x: 0, y: 0, width: 0, height: rect.height },
      centredText({
        id: `${key}text`,
        text: writtenText(element.text ?? ''),
        y: rect.height / 2,
        size: style.size,
        weight: style.weight,
        colour: 'stars',
        font: style.font,
        fit: rect.width - side,
      }),
    ],
  };
  // The pill is the box of its text, wherever the text puts its own origin: a row puts it at the
  // left of the element.
  return {
    vars: {},
    nodes: [
      boxNode(key, element),
      {
        type: 'group',
        id: `${key}row`,
        x: 0,
        y: 0,
        width: rect.width,
        height: rect.height,
        layout: { direction: 'row', gap: 0, align: 'start' },
        children: [pill],
      },
    ],
  };
}

/** The colour of the badge of each kind of mod, and of one that has no kind. */
const MOD_COLOURS: readonly (readonly [readonly string[], string])[] = [
  [['HD', 'FL', 'FI', 'BL'], '#ffd36e'],
  [['HR', 'SD', 'PF'], '#ff8a7a'],
  [['DT', 'NC', 'DA'], '#c79bff'],
  [['EZ', 'NF', 'HT', 'DC'], '#8fe3a5'],
  [['RX', 'AP', 'AT', 'SO', 'CN'], '#7cc4ff'],
];
const NO_MOD_COLOUR = '#3a4150';
const OTHER_MOD_COLOUR = '#b4bccb';
/** The text on a badge: dark, and the light grey of `NM` on its dark badge. */
const BADGE_TEXT = '#141821';

/** The most mods a row of badges holds: as many as a play's list of mods can have. */
const MAX_BADGES = STYLE_PACK_LIMITS.mods;

/** The expression of a badge's colour by the acronym of the mod it is for. */
function badgeColour(): string {
  const pairs = MOD_COLOURS.flatMap(([acronyms, colour]) =>
    acronyms.map((acronym) => `'${acronym}', ${colour}`),
  );
  return `match(item.acronym, 'NM', ${NO_MOD_COLOUR}, ${pairs.join(', ')}, ${OTHER_MOD_COLOUR})`;
}

/**
 * The mods of the play as a row of badges, at least 1.7 heights wide and 0.3 of a height wider
 * than their text, a quarter of a height apart, the row at the left, middle or right of the box.
 */
export function modBadgeParts(element: CardElement, key: string): PillParts {
  const { rect, style } = element;
  const height = rect.height;
  const side = height * 0.3;
  const align = { left: 'start', center: 'center', right: 'end' } as const;
  return {
    vars: {},
    nodes: [
      // A row of more mods than the box holds runs out of it, and the card goes on closing up
      // round the box: the group hugs the box alone, and the row, which is sized by the group
      // (shares), is not counted.
      {
        type: 'group',
        id: `${key}holder`,
        hug: true,
        children: [
          boxNode(key, element),
          {
            type: 'repeat',
            id: `${key}mods`,
            each: 'play.modBadges',
            max: MAX_BADGES,
            x: 0,
            y: 0,
            width: '100%',
            height: '100%',
            layout: { direction: 'row', gap: height * 0.25, align: align[style.align] },
            item: {
              type: 'group',
              id: `${key}badge`,
              hug: true,
              padding: [0, side, 0, side],
              minWidth: height * 1.7,
              centerX: true,
              children: [
                {
                  type: 'rect',
                  id: `${key}plate`,
                  width: '100%',
                  height: '100%',
                  radius: `min(${height * 0.25}, theme.card.radius)`,
                  fill: badgeColour(),
                },
                { type: 'rect', id: `${key}rule`, x: 0, y: 0, width: 0, height },
                centredText({
                  id: `${key}text`,
                  text: '{item.acronym}',
                  y: height / 2,
                  size: style.size,
                  weight: 800,
                  colour: `match(item.acronym, 'NM', ${OTHER_MOD_COLOUR}, ${BADGE_TEXT})`,
                  extra: { letterSpacing: 0.04 * style.size },
                }),
              ],
            },
          },
        ],
      },
    ],
  };
}
