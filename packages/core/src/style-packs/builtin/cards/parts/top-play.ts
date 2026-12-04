/**
 * One row of the player's best scores, for the `repeat` over `online.topPlays`: the grade, a
 * small picture of the beatmap, its title with the mods, when it was set and its rank on the
 * line below, and the pp. The row of this play (`item.live`) stands on a tint of the accent
 * colour with a bar at its left.
 */

import type { StyleNode } from '../../../types.ts';
import { ACCENT, cornerRadius, inkOn, num } from '../expr.ts';
import { cardText, unhandled } from './common.ts';
import type { PartContext } from './common.ts';
import { modColour } from './mods.ts';

export interface TopPlayRowSpec {
  readonly id: string;
  readonly width: number;
  readonly height: number;
}

const GRADE_WIDTH = 34;
const THUMB = { width: 64, height: 36 } as const;
/** What the pp reserves of a row's width: a three-digit pp (`857pp`) and the gap before it. */
const PP_WIDTH = 86;
/**
 * What each character of the pp text beyond three adds to what it reserves: a digit is about 15
 * units wide at the pp's size and a comma about 7, so a four-digit pp (`1,857pp`, two characters
 * more) is about 24 units wider than a three-digit one in every look, and a five-digit one about
 * 40.
 */
const PP_CHARACTER_WIDTH = 13;

/**
 * The width a row's pp reserves, as an expression: {@link PP_WIDTH} for a pp of up to three
 * digits (and for a score with none), more for each character beyond them, so that the title
 * and the line under it give way to a pp that is wider.
 */
const PP_ROOM = `(item.pp == null ? ${PP_WIDTH} : ${PP_WIDTH} + ${PP_CHARACTER_WIDTH} * max(0, length(thousands(item.pp)) - 3))`;

/** The mods of a row, hugged so that the text after them follows their width. */
function modBox(
  context: PartContext,
  id: string,
  name: string,
  colour: string,
  visible: string | null,
): StyleNode {
  return {
    type: 'group',
    id: `${id}-modbox-${name}`,
    ...(visible === null ? {} : { visible }),
    hug: true,
    children: [
      {
        type: 'repeat',
        id: `${id}-mods-${name}`,
        each: 'slice(online.topPlays.mods, item.modStart, item.modEnd)',
        max: 8,
        layout: { direction: 'row', gap: 4 },
        x: 0,
        y: 0,
        width: 0,
        height: 20,
        item: cardText(context, {
          id: `${id}-mod-${name}`,
          text: '{item.acronym}',
          valign: 'top',
          size: 17,
          weight: 900,
          colour,
          flat: true,
        }),
      },
    ],
  };
}

/** What stands behind a row: the lit row's tint and bar, or a plate for every row, by the look. */
function rowBackground(context: PartContext, spec: TopPlayRowSpec): StyleNode[] {
  const style = context.tokens.topPlay;
  const { id, width, height } = spec;
  switch (style.kind) {
    case 'tint':
      return [
        {
          type: 'rect',
          id: `${id}-tint`,
          visible: 'item.live',
          x: -14,
          y: -2,
          width: width + 28,
          height: height + 4,
          fill: `alpha(${ACCENT}, 0.18)`,
        },
        {
          type: 'rect',
          id: `${id}-bar`,
          visible: 'item.live',
          x: -14,
          y: -2,
          width: style.bar,
          height: height + 4,
          fill: ACCENT,
        },
      ];
    case 'block':
      return [
        {
          type: 'rect',
          id: `${id}-plate`,
          x: -6,
          width: width + 12,
          height: height - 6,
          fill: 'item.live ? theme.text : theme.surfaceSolid',
        },
      ];
    case 'dash':
      return [
        {
          type: 'rect',
          id: `${id}-bar`,
          visible: 'item.live',
          x: -28,
          y: height / 2 - 1,
          width: 16,
          height: 2,
          fill: ACCENT,
        },
      ];
    case 'slanted':
      return [
        {
          type: 'polygon',
          id: `${id}-plate`,
          x: -8,
          points: [
            [10, 0],
            [num(width + 16), 0],
            [num(width + 6), height - 6],
            [0, height - 6],
          ],
          fill: `item.live ? ${ACCENT} : theme.surfaceSolid`,
        },
      ];
    default:
      return unhandled('top plays', style.kind);
  }
}

/** The row of the score `item` of `online.topPlays`, at the origin of its group. */
export function topPlayRow(context: PartContext, spec: TopPlayRowSpec): StyleNode {
  const { tokens } = context;
  const style = tokens.topPlay;
  const { id, width, height } = spec;
  const thumbX = GRADE_WIDTH + 6;
  const textX = thumbX + THUMB.width + 12;
  const textWidth = `${num(width - textX)} - ${PP_ROOM}`;
  const thumbY = (height - THUMB.height) / 2;
  const small = cornerRadius(tokens, 5);
  // What the lit row's text is written in, and whether the row is a plate it is written on.
  const live = {
    tint: 'theme.text',
    block: 'theme.surfaceSolid',
    dash: ACCENT,
    slanted: inkOn(ACCENT),
  }[style.kind];
  const onPlate = style.kind === 'block' || style.kind === 'slanted';
  const text = (normal: string): string => `item.live ? ${live} : ${normal}`;
  const background = rowBackground(context, spec);
  return {
    type: 'group',
    id,
    width,
    height,
    children: [
      ...background,
      cardText(context, {
        id: `${id}-grade`,
        text: '{item.grade}',
        x: 0,
        y: num(height / 2),
        valign: 'middle',
        size: 26,
        weight: 900,
        colour: onPlate ? text('item.grade.colour') : 'item.grade.colour',
        font: 'display',
        flat: true,
      }),
      {
        type: 'rect',
        id: `${id}-blank`,
        visible: 'item.cover == null',
        x: thumbX,
        y: thumbY,
        width: THUMB.width,
        height: THUMB.height,
        radius: small,
        fill: 'theme.surfaceSolid',
      },
      {
        type: 'image',
        id: `${id}-cover`,
        src: 'item.cover',
        fit: 'cover',
        x: thumbX,
        y: thumbY,
        width: THUMB.width,
        height: THUMB.height,
        radius: small,
      },
      cardText(context, {
        id: `${id}-title`,
        text: '{item.title}',
        x: textX,
        y: 4,
        size: 22,
        weight: 800,
        colour: text('theme.text'),
        cut: textWidth,
        flat: true,
      }),
      {
        // The mods, each in the colour of its kind, then when the score was set and its rank.
        type: 'group',
        id: `${id}-line`,
        x: textX,
        y: 32,
        height: 20,
        hug: true,
        // Mods and `ago · #rank` are a line of their own width: squeezed, not cut, when the pp
        // leaves less room than they take.
        fitWidth: textWidth,
        origin: [0, '50%'],
        layout: { direction: 'row', gap: 6 },
        children: [
          ...(onPlate
            ? [
                // On a plate the lit row writes its mods in its ink, not in their colours; a
                // repeat cannot see the row, so the two ways are two boxes the row chooses from.
                modBox(context, id, 'lit', live, 'item.live'),
                modBox(context, id, 'plain', modColour('item.acronym'), 'not item.live'),
              ]
            : [modBox(context, id, 'plain', modColour('item.acronym'), null)]),
          cardText(context, {
            id: `${id}-when`,
            // A score the user added says nothing of when it was set: only its place.
            text: "{item.ago == '' ? '' : item.ago + ' · '}#{item.rank}",
            valign: 'top',
            size: 17,
            weight: 700,
            colour: onPlate ? `item.live ? alpha(${live}, 0.7) : theme.muted` : 'theme.muted',
            flat: true,
          }),
        ],
      },
      cardText(context, {
        id: `${id}-pp`,
        text: "{item.pp == null ? '' : thousands(item.pp) + 'pp'}",
        x: width,
        y: num(height / 2),
        align: 'right',
        valign: 'middle',
        size: 26,
        weight: 900,
        colour: text('theme.text'),
        font: 'numbers',
        flat: true,
      }),
    ],
  };
}
