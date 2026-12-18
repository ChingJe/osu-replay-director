/**
 * One row of the player's best scores, for the `repeat` over `online.topPlays`: the grade, a
 * small picture of the beatmap, its title with the mods, when it was set and its rank on the
 * line below, and the pp. The row of this play (`item.live`) stands on a tint of the accent
 * colour with a bar at its left.
 */

import type { StyleNode } from '../../../types.ts';
import { brackets } from '../../bracket-draw.ts';
import { CUT_COLOURS, cutEdge, cutPlate } from '../../cut-draw.ts';
import { inkRect } from '../../paper-draw.ts';
import { ACCENT, cornerRadius, inkOn, num } from '../expr.ts';
import { cardText, unhandled } from './common.ts';
import type { PartContext } from './common.ts';
import { modColour } from './mods.ts';
import type { CardPaper } from '../card-paper-tokens.ts';
import type { TopPlayTokens } from '../token-types.ts';

export interface TopPlayRowSpec {
  readonly id: string;
  readonly width: number;
  readonly height: number;
  /** The row is the one of this play (a look on paper gives only this row a plate). */
  readonly live?: boolean;
}

const GRADE_WIDTH = 34;
/** How far the corners of the plate of the lit row are cut (`cut` top plays). */
const ROW_CUT = 10;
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

/** How high a skin's icon is drawn in a row of the list: the height of the row's title. */
const MOD_ICON_HEIGHT = 22;

/**
 * The most mods a row can have to draw them as icons; a row with more draws them all as text. A
 * frame may draw 2000 shapes at most, and every row of the list (ten) holds its mods' boxes in
 * full, twice on a plate (the lit row writes in its ink): four icons is what the looks on a plate
 * afford, five the others.
 */
const MOD_ICONS_ON_PLATE = 4;
const MOD_ICONS_OFF_PLATE = 5;

/**
 * The mods of a row, hugged so that the text after them follows their width. `visible` says
 * which rows the box is for; with `icons` the box is the one of a row that has an icon for some
 * of its mods (`item.hasModIcons`): each mod is its icon, `MOD_ICON_HEIGHT` high and as wide as
 * its picture, or, for a mod with none, its text as in the plain box; the icons are laid over
 * each other by the room of the row's own box, as the picture of the plain row is. Without
 * `icons` the box is the one of a row that has none (and so is a row of a pack with no skin).
 */
function modBox(
  context: PartContext,
  id: string,
  name: string,
  colour: string,
  visible: string | null,
  icons = false,
  onPlate = false,
): StyleNode {
  const paper =
    context.tokens.topPlay.kind === 'paper' ? paperTokens(context).results.rowMods : undefined;
  const text = (extra?: string): StyleNode =>
    cardText(context, {
      id: `${id}-mod-${name}${icons ? '-icons' : ''}`,
      text: '{item.acronym}',
      valign: 'top',
      size: 17,
      weight: 900,
      colour: paper === undefined ? colour : 'theme.text',
      flat: true,
      ...(extra === undefined ? {} : { visible: extra }),
      // On paper each mod is written on a plate in the colour of its kind.
      ...(paper === undefined
        ? {}
        : {
            extra: {
              plate: {
                fill: modColour('item.acronym'),
                radius: 0,
                padding: paper.padding,
                height: paper.height,
              },
            },
          }),
    });
  // The icon box is for a row with an icon among at most as many mods as it has room for; a row
  // with more mods (or none with an icon) keeps the plain box, which draws every mod.
  const cap = onPlate ? MOD_ICONS_ON_PLATE : MOD_ICONS_OFF_PLATE;
  const fits = `item.hasModIcons and item.modEnd - item.modStart <= ${cap}`;
  const rowGate = icons ? fits : `not (${fits})`;
  const gate = visible === null ? rowGate : `${visible} and ${rowGate}`;
  return {
    type: 'group',
    id: `${id}-modbox-${name}${icons ? '-icons' : ''}`,
    visible: gate,
    hug: true,
    children: [
      {
        type: 'repeat',
        id: `${id}-mods-${name}${icons ? '-icons' : ''}`,
        each: 'slice(online.topPlays.mods, item.modStart, item.modEnd)',
        max: icons ? (onPlate ? MOD_ICONS_ON_PLATE : MOD_ICONS_OFF_PLATE) : 8,
        layout: { direction: 'row', gap: paper?.gap ?? 4 },
        x: 0,
        y: 0,
        width: 0,
        height: icons ? MOD_ICON_HEIGHT : 20,
        item: icons
          ? {
              type: 'group',
              id: `${id}-mod-slot-${name}`,
              hug: true,
              children: [
                {
                  type: 'image',
                  id: `${id}-mod-icon-${name}`,
                  visible: 'item.icon != null',
                  src: 'item.icon',
                  width: `${MOD_ICON_HEIGHT} * item.icon.aspect`,
                  height: MOD_ICON_HEIGHT,
                  fit: 'contain',
                },
                text('item.icon == null'),
              ],
            }
          : text(),
      },
    ],
  };
}

/** The paper tokens of a look whose top plays are printed on paper (`TopPlayTokens.kind` `paper`). */
function paperTokens(context: PartContext): CardPaper {
  const { paper } = context.tokens;
  if (paper === undefined) {
    throw new RangeError('The top plays are printed on paper, but the look has no paper tokens');
  }
  return paper;
}

/** What the text of the lit row is written in. */
function litInk(context: PartContext, kind: TopPlayTokens['kind']): string {
  switch (kind) {
    case 'tint':
    case 'cut':
      return 'theme.text';
    case 'block':
      return 'theme.surfaceSolid';
    case 'dash':
    case 'brackets':
      return ACCENT;
    case 'slanted':
      return inkOn(ACCENT);
    case 'paper':
      return paperTokens(context).results.row.live;
    default:
      return unhandled('top plays', kind);
  }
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
    case 'cut':
      // Only the row of this play has a plate: raised, with the look's outline and the accent in
      // its upper left cut.
      return [
        {
          ...cutPlate(`${id}-plate`, {
            x: -6,
            width: width + 12,
            height: height - 6,
            cut: ROW_CUT,
            fill: CUT_COLOURS.raised,
          }),
          visible: 'item.live',
        },
        { ...cutEdge(`${id}-edge`, { cut: ROW_CUT, x: -6 }), visible: 'item.live' },
      ];
    case 'paper': {
      // Only the row of this play has a plate, in the accent with the second ink beside it.
      if (spec.live !== true) return [];
      const { secondInk, results } = paperTokens(context);
      const plate = {
        type: 'rect',
        id: `${id}-plate`,
        x: -6,
        width: width + 12,
        height: height - 6,
      } satisfies StyleNode;
      return [
        inkRect(`${id}-ink`, plate, secondInk, results.row.off),
        { ...plate, fill: results.row.fill },
      ];
    }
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
    case 'brackets':
      return [
        brackets(`${id}-frame`, {
          x: -4,
          y: 1,
          width: width + 8,
          height: height - 3,
          arm: 8,
          stroke: 2,
          visible: 'item.live',
        }),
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
  const live = litInk(context, style.kind);
  const onPlate = style.kind === 'block' || style.kind === 'slanted' || style.kind === 'paper';
  const text = (normal: string): string => `item.live ? ${live} : ${normal}`;
  const background = rowBackground(context, spec);
  const gradeColour = !onPlate
    ? 'item.grade.colour'
    : style.kind === 'paper'
      ? text(paperTokens(context).results.row.grade)
      : text('item.grade.colour');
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
        colour: gradeColour,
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
                modBox(context, id, 'lit', live, 'item.live', false, true),
                modBox(
                  context,
                  id,
                  'plain',
                  modColour('item.acronym'),
                  'not item.live',
                  false,
                  true,
                ),
                modBox(context, id, 'lit', live, 'item.live', true, true),
                modBox(
                  context,
                  id,
                  'plain',
                  modColour('item.acronym'),
                  'not item.live',
                  true,
                  true,
                ),
              ]
            : [
                modBox(context, id, 'plain', modColour('item.acronym'), null),
                modBox(context, id, 'plain', modColour('item.acronym'), null, true),
              ]),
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
