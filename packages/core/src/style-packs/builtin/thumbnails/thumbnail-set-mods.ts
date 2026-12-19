/**
 * The mods row of the thumbnail styles of the sets: its option `Mods size`, and the row itself in
 * its two forms (the badges as they always were, and the icons of a skin).
 */

import type { StyleNode, StyleParam } from '../../types.ts';
import { MODS_SIZE_DEFAULT } from './mods-size.ts';
import type { SetLook } from './thumbnail-set-looks.ts';
import { cornerBrackets } from '../bracket-draw.ts';
import { plateOf, setText } from './thumbnail-set-plates.ts';

/**
 * The height of the mods row (`Mods size`): the text badges, the plate of `+N` and the icons of a
 * skin are all this high. 52 is what the thumbnails drew before the option was added, so a
 * thumbnail that does not store it is drawn as it was; the built-in layout presets and a new
 * project write 72, the height of the player's name plate.
 */
export const MODS_SIZE_PARAM: StyleParam = {
  key: 'modsSize',
  kind: 'number',
  label: 'Mods size',
  default: MODS_SIZE_DEFAULT,
  min: 40,
  max: 96,
  step: 1,
  unit: 'px',
  help: 'How high the mods row is: the badges and the icons of a skin. Rows wider than the room they have are drawn smaller as a whole.',
};

/** The most badges the mods row shows; with more mods the last place says how many are left. */
const MOD_PLACES = 6;

/** Whether the last place of the mods row is the "+N" plate: there are more mods than places. */
const MORE_MODS = `index == ${MOD_PLACES - 1} and length(play.modList) > ${MOD_PLACES}`;

/** The mods row's option, as an expression. */
const MODS_SIZE = 'var(--modsSize)';

/**
 * The most badges the plain row (see `modsRows`) holds. Three badges, one of them the widest
 * acronym a mod has (a speed mod written with its rate, nine characters), fit the room the row has in
 * every shipped font with room to spare for what a measurer without kerning gets wrong; a row of
 * more badges is left to the form that fits it to its room.
 */
const PLAIN_ROW_MODS = 3;

/** Whether the mods row is drawn in its plain form: badges at the old height, as many as always fit. */
const PLAIN_ROW = `play.hasModIcons != true and ${MODS_SIZE} <= ${MODS_SIZE_DEFAULT} and length(play.modList) <= ${PLAIN_ROW_MODS}`;

/** `size` (a length at the height `MODS_SIZE_DEFAULT`) as it is at the row's height, in whole pixels. */
function scaled(size: number): string {
  return `floor(${MODS_SIZE} * ${size} / ${MODS_SIZE_DEFAULT} + 0.5)`;
}

/** The text a mod plate says: the mod, or `+N` for the last place of a row with more mods than places. */
const MOD_TEXT = `{${MORE_MODS} ? '+' + fixed(length(play.modList) - ${MOD_PLACES - 1}, 0) : item.acronym}`;

/** The badge of one mod, or the `+N` plate: written on the look's plate, as high as the row. */
function modPlate(look: SetLook, id: string, visible?: string): StyleNode {
  return plateOf({
    id,
    ...(visible === undefined ? {} : { visible }),
    plate: look.mod,
    padX: scaled(14),
    height: MODS_SIZE,
    ...(look.paper.kind === 'none'
      ? {}
      : { ink: { id: `${id}-ink`, off: look.paper.mod.off, fill: look.paper.secondInk } }),
    children: [
      setText({
        outline: look.outline,
        id: `${id}-text`,
        role: 'body',
        text: MOD_TEXT,
        x: 0,
        y: `${MODS_SIZE} / 2`,
        size: scaled(30),
        weight: look.mod.weight ?? 800,
        colour: look.mod.ink,
      }),
      ...(look.bracket.kind === 'none'
        ? []
        : cornerBrackets(`${id}-br`, {
            ...look.bracket.mod,
            padLeft: scaled(14),
            height: MODS_SIZE,
          })),
    ],
  });
}

/** The top of the mods row, under the name plate. */
const MODS_TOP = 490;

/** Where the mods row stands: from the name plate's left edge, in the room it has to the right. */
export interface ModsBox {
  readonly x: number;
  readonly width: number;
}

/**
 * The mods row of the player block, in the form that suits the data: with the options at their
 * old height (52), no icon in it and up to three mods, the badges stand in a row as they always
 * did (that row always fits); otherwise (a larger row, a skin's icons, or more mods) each mod is
 * its icon, as wide as its picture, or its badge, and the row as a whole is drawn smaller about
 * its left edge when it is wider than its room, measured as drawn in the fonts it is drawn in.
 */
export function modsRows(look: SetLook, box: ModsBox): StyleNode[] {
  return [
    {
      type: 'repeat',
      id: 'mods',
      visible: PLAIN_ROW,
      each: 'play.modList',
      max: MOD_PLACES,
      x: box.x,
      y: MODS_TOP,
      width: box.width,
      height: MODS_SIZE,
      layout: { direction: 'row', gap: 10, align: 'start' },
      item: modPlate(look, 'mod'),
    },
    {
      type: 'group',
      id: 'mods-fit',
      visible: `not (${PLAIN_ROW})`,
      x: box.x,
      y: MODS_TOP,
      hug: true,
      // A row wider than its room is drawn smaller as a whole, at any height: wide icons and many
      // badges would otherwise run past the room (a short row of badges at the old height has its
      // own form).
      fitWidth: box.width,
      origin: [0, '50%'],
      children: [
        {
          type: 'repeat',
          id: 'mods-list',
          each: 'play.modList',
          max: MOD_PLACES,
          x: 0,
          y: 0,
          width: 0,
          height: MODS_SIZE,
          layout: { direction: 'row', gap: 10, align: 'start' },
          item: {
            type: 'group',
            id: 'mod-slot',
            hug: true,
            children: [
              {
                type: 'image',
                id: 'mod-icon',
                visible: `item.icon != null and not (${MORE_MODS})`,
                src: 'item.icon',
                width: `${MODS_SIZE} * item.icon.aspect`,
                height: MODS_SIZE,
                fit: 'contain',
              },
              modPlate(look, 'mod-badge', `item.icon == null or ${MORE_MODS}`),
            ],
          },
        },
      ],
    },
  ];
}
