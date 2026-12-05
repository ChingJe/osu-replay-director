/**
 * The mods of a leaderboard row drawn as the icons of the clip's skin: each mod in the row's mods
 * is an icon of the height `MOD_ICON_HEIGHT`, as wide as its picture (`item.icon.aspect`), and a
 * mod the skin has no icon for is a small badge of the same height. They stand in a column of a
 * fixed width, from its left edge. When they do not all fit, each later one is drawn on top of
 * the one before, which shows only part of its width (the same share for all of them, never less
 * than `LEAST_SHOWN` of it), and when even that is too wide the whole row is drawn smaller.
 *
 * The nodes are those of any style pack: the list `leaderboard.rowMods` and the row's `modStart`
 * and `modEnd` are the names a third party can read too.
 */

import type { StyleNode } from '../../types.ts';

/** The height of an icon in a row, px at the leaderboard's natural size (17 px in a 316 × 424 box). */
const MOD_ICON_HEIGHT = 16;

/** The least share of an icon an icon on top of it leaves in view. */
const LEAST_SHOWN = 0.3;

/** What a mod without an icon is written on: the width of one letter of its small badge, and the room around the letters. */
const BADGE_LETTER = 6;
const BADGE_ROOM = 6;

/**
 * The most mods a row draws. The data gives up to 32 (`STYLE_PACK_LIMITS.mods`), but every row of
 * a leaderboard draws this many slots, and the frame may not draw more than 2000 shapes (20 is
 * the most that fits for the leaderboards with the most shapes); a play does not have this many mods.
 */
const MAX_ROW_MODS = 20;

/** What a style supplies so that the badges are written in its own hand. */
export interface ModBadgeLook {
  /** The colour of a badge's plate (an expression). */
  readonly fill: string;
  /** Writes `text` centred on (`x`, `y`) in at most `maxWidth`, squeezed to it. */
  readonly text: (spec: {
    readonly id: string;
    readonly text: string;
    readonly x: string | number;
    readonly y: number;
    readonly maxWidth: string | number;
  }) => StyleNode;
}

/** The width a mod takes in the row before the icons are laid over each other (an expression of the mod). */
function ownWidth(high: number): string {
  return `(item.icon != null ? ${high} * item.icon.aspect : ${BADGE_LETTER} * length(item.acronym) + ${BADGE_ROOM})`;
}

/**
 * The width an item takes along the row: all of it for the last, and for the others the share
 * that leaves the whole row the column's width when it is as wide as this one (at least
 * `LEAST_SHOWN`, at most all of it).
 */
function footprint(column: number, own: string): string {
  const share = `max(${LEAST_SHOWN}, min(1, (${column} - ${own}) / (max(count - 1, 1) * ${own})))`;
  return `index == count - 1 ? ${own} : ${share} * ${own}`;
}

/**
 * The group of a row's mods as icons: `column` px wide, `height` high, at (`x`, `y`) in the row,
 * drawn only when `item.hasModIcons` says the row's mods are icons.
 */
export function modIconsGroup(spec: {
  readonly x: number | string;
  readonly y: number | string;
  readonly column: number;
  readonly height: number;
  readonly badge: ModBadgeLook;
  /** How high an icon is; `MOD_ICON_HEIGHT` when left out. */
  readonly iconHeight?: number;
  /** What the group is drawn when (an expression of the row); `item.hasModIcons` when left out. */
  readonly visible?: string;
}): StyleNode {
  const { column, height, badge } = spec;
  const high = spec.iconHeight ?? MOD_ICON_HEIGHT;
  const OWN_WIDTH = ownWidth(high);
  return {
    type: 'group',
    id: 'mod-icons',
    visible: spec.visible ?? 'item.hasModIcons',
    x: spec.x,
    y: spec.y,
    width: column,
    height,
    children: [
      {
        type: 'group',
        id: 'mod-icons-row',
        hug: true,
        y: (height - high) / 2,
        height: high,
        origin: [0, '50%'],
        fitWidth: column,
        children: [
          {
            type: 'repeat',
            id: 'mod-icons-list',
            each: 'slice(leaderboard.rowMods, item.modStart, item.modEnd)',
            max: MAX_ROW_MODS,
            layout: { direction: 'row', gap: 0 },
            x: 0,
            y: 0,
            width: 0,
            height: high,
            item: {
              type: 'group',
              id: 'mod',
              width: footprint(column, OWN_WIDTH),
              height: high,
              children: [
                {
                  type: 'image',
                  id: 'mod-icon',
                  visible: 'item.icon != null',
                  src: 'item.icon',
                  width: `${high} * item.icon.aspect`,
                  height: high,
                  fit: 'contain',
                },
                {
                  type: 'group',
                  id: 'mod-badge',
                  visible: 'item.icon == null',
                  width: OWN_WIDTH,
                  height: high,
                  children: [
                    {
                      type: 'rect',
                      id: 'mod-badge-plate',
                      width: OWN_WIDTH,
                      height: high,
                      radius: 3,
                      fill: badge.fill,
                    },
                    badge.text({
                      id: 'mod-badge-text',
                      text: '{item.acronym}',
                      x: `${OWN_WIDTH} / 2`,
                      y: high / 2 + 0.5,
                      maxWidth: `${OWN_WIDTH} - 2`,
                    }),
                  ],
                },
              ],
            },
          },
        ],
      },
    ],
  };
}
