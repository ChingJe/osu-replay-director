/**
 * A list of mods drawn as the icons of the clip's skin: each mod of a leaderboard row (or of any
 * other list of mods the caller names) is an icon of the height `MOD_ICON_HEIGHT`, as wide as its picture (`item.icon.aspect`), and a
 * mod the skin has no icon for is a small badge of the same height. They stand in a column of a
 * fixed width, from its left edge. When they do not all fit, each later one is drawn on top of
 * the one before, which shows only part of its width (the same share for all of them, never less
 * than `LEAST_SHOWN` of it), and when even that is too wide the whole row is drawn smaller.
 *
 * The nodes are those of any style pack: the list `leaderboard.rowMods` and the row's `modStart`
 * and `modEnd` (or the list `play.modList`) are the names a third party can read too.
 */

import type { StyleNode } from '../../types.ts';
import { withSpeed } from '../shared.ts';

/** The height of an icon in a row, px at the leaderboard's natural size (17 px in a 316 × 424 box). */
export const MOD_ICON_HEIGHT = 16;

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
  /** The colour of a badge's plate (an expression); none when `plate` draws it. */
  readonly fill?: string;
  /** A plate of the style's own shape, `width` (an expression) by `height` px; drawn instead of the rectangle of `fill`. */
  readonly plate?: (spec: {
    readonly id: string;
    readonly width: string;
    readonly height: number;
  }) => StyleNode;
  /** The corner radius of its plate; 3 when left out. */
  readonly radius?: number;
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
function ownWidth(high: number, letter: number, room: number): string {
  return `(item.icon != null ? ${high} * item.icon.aspect : ${letter} * length(item.acronym) + ${room})`;
}

/** Where along its column a row that is drawn smaller as a whole stays put (CSS `transform-origin`). */
const ALIGN_ORIGIN = { start: 0, center: '50%', end: '100%' } as const;

/** The mods of a leaderboard row: its slice of the list of all the rows' mods. */
const ROW_MODS = 'slice(leaderboard.rowMods, item.modStart, item.modEnd)';

/**
 * The width an item takes along the row: all of it for the last, and for the others the share
 * that leaves the whole row the column's width when it is as wide as this one (at least
 * `LEAST_SHOWN`, at most all of it).
 */
function footprint(column: number | string, own: string, gap: number): string {
  // The gaps between the icons are not the icons' to give up: they come off the column first.
  const room = `${column} - ${own} - ${gap} * (count - 1)`;
  const share = `max(${LEAST_SHOWN}, min(1, (${room}) / (max(count - 1, 1) * ${own})))`;
  return `index == count - 1 ? ${own} : ${share} * ${own}`;
}

/**
 * The group of a list of mods as icons: `column` px wide, `height` high, at (`x`, `y`) in its
 * parent, drawn only when `visible` (`item.hasModIcons`, the row's) says the mods are icons.
 */
export function modIconsGroup(spec: {
  readonly x: number | string;
  readonly y: number | string;
  /** How wide the icons may be before they are laid over each other (px, or an expression). */
  readonly column: number | string;
  readonly height: number;
  readonly badge: ModBadgeLook;
  /** How high an icon is; `MOD_ICON_HEIGHT` when left out. */
  readonly iconHeight?: number;
  /** The width of one letter of a badge and the room around its letters, px (for a size of text other than a leaderboard row's). */
  readonly badgeLetter?: number;
  readonly badgeRoom?: number;
  /** The space between two icons, px; none when left out. The icons give up their share of the column to it before they are laid over each other. */
  readonly gap?: number;
  /** What the group is drawn when (an expression of the row); `item.hasModIcons` when left out. */
  readonly visible?: string;
  /** The list of the mods (an expression); the row's slice of `leaderboard.rowMods` when left out. */
  readonly each?: string;
  /** The most mods drawn; `MAX_ROW_MODS` when left out. */
  readonly max?: number;
  /**
   * Which end of the column the icons stand at, and so which end a row that is drawn smaller
   * keeps; the start when left out.
   */
  readonly align?: keyof typeof ALIGN_ORIGIN;
  /** Whether icons that do not fit are laid over each other before the row is drawn smaller; they are when left out. */
  readonly overlaps?: boolean;
  /** Added to the id of every node, for a pack that draws the group more than once. */
  readonly suffix?: string;
  /**
   * The speed of the play, drawn when `shown` right after the mod that sets it, `gap` px from it
   * (written in the row's own coordinates: `y` is counted from the top of an icon, `iconHeight`
   * high); the row, with it, is drawn smaller as a whole when it is wider than the column.
   */
  readonly speed?: { readonly shown: string; readonly gap: number; readonly node: StyleNode };
}): StyleNode {
  const { column, height, badge } = spec;
  const high = spec.iconHeight ?? MOD_ICON_HEIGHT;
  const align = spec.align ?? 'start';
  const OWN_WIDTH = ownWidth(high, spec.badgeLetter ?? BADGE_LETTER, spec.badgeRoom ?? BADGE_ROOM);
  const suffix = spec.suffix ?? '';
  const gap = spec.gap ?? 0;
  const list: StyleNode & { readonly item: StyleNode } = {
    type: 'repeat',
    id: `mod-icons-list${suffix}`,
    each: spec.each ?? ROW_MODS,
    max: spec.max ?? MAX_ROW_MODS,
    layout: { direction: 'row', gap },
    x: 0,
    y: 0,
    width: 0,
    height: high,
    item: {
      type: 'group',
      id: `mod${suffix}`,
      width: spec.overlaps === false ? OWN_WIDTH : footprint(column, OWN_WIDTH, gap),
      height: high,
      children: [
        {
          type: 'image',
          id: `mod-icon${suffix}`,
          visible: 'item.icon != null',
          src: 'item.icon',
          width: `${high} * item.icon.aspect`,
          height: high,
          fit: 'contain',
        },
        {
          type: 'group',
          id: `mod-badge${suffix}`,
          visible: 'item.icon == null',
          width: OWN_WIDTH,
          height: high,
          children: [
            ...(badge.plate !== undefined
              ? [badge.plate({ id: `mod-badge-plate${suffix}`, width: OWN_WIDTH, height: high })]
              : badge.fill === undefined
                ? []
                : [
                    {
                      type: 'rect' as const,
                      id: `mod-badge-plate${suffix}`,
                      width: OWN_WIDTH,
                      height: high,
                      radius: badge.radius ?? 3,
                      fill: badge.fill,
                    },
                  ]),
            badge.text({
              id: `mod-badge-text${suffix}`,
              text: '{item.acronym}',
              x: `${OWN_WIDTH} / 2`,
              y: high / 2 + 0.5,
              maxWidth: `${OWN_WIDTH} - 2`,
            }),
          ],
        },
      ],
    },
  };
  const row: StyleNode = {
    type: 'group',
    id: `mod-icons-row${suffix}`,
    hug: true,
    y: (height - high) / 2,
    height: high,
    origin: [ALIGN_ORIGIN[align], '50%'],
    fitWidth: column,
    children:
      spec.speed === undefined
        ? [list]
        : [
            {
              type: 'group',
              id: `mod-icons-run${suffix}`,
              hug: true,
              children: withSpeed(list, {
                shown: spec.speed.shown,
                // Beside the speed the icons are not laid over each other: the row is drawn smaller.
                item: { ...list.item, width: OWN_WIDTH },
                gap: spec.speed.gap,
                height: high,
                speed: spec.speed.node,
              }),
            },
          ],
    ...(spec.speed === undefined ? {} : { layout: { direction: 'row', gap: spec.speed.gap } }),
  };
  return {
    type: 'group',
    id: `mod-icons${suffix}`,
    visible: spec.visible ?? 'item.hasModIcons',
    x: spec.x,
    y: spec.y,
    width: column,
    height,
    // The row is laid at the end of the column it stands in, or in its middle.
    ...(align === 'start' ? {} : { layout: { direction: 'row', gap: 0, align } }),
    children: [row],
  };
}
