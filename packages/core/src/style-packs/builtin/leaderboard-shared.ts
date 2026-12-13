import { BOARD_ORDER_OPTION, BOARD_SIZE_OPTION } from '../board-data-options.ts';
import type { StyleNode, StyleParam } from '../types.ts';

/** How many rows a leaderboard style shows (the live row is always one of them). */
export function rowsParam(fallback: number, max = 10, label = 'Rows'): StyleParam {
  return { key: 'rows', kind: 'number', label, default: fallback, min: 3, max, step: 1 };
}

/** What the leaderboard ranks the play by (a clip of its own: no other clip reads it). */
export const ORDER_PARAM: StyleParam = BOARD_ORDER_OPTION;

/** How many of the scores the osu! API gave the board lists, 50 or 100. */
export const SIZE_PARAM: StyleParam = BOARD_SIZE_OPTION;

/**
 * The variables the leaderboard styles share: the rows they draw (the first `rows`, with the
 * live row always among them) and whether the board ranks by pp.
 */
export const BOARD_VARS = {
  shown: "take(leaderboard.rows, var(--rows), 'live')",
  byPp: "(leaderboard.order ?? 'pp') == 'pp'",
} as const;

/**
 * A rank's `maxWidth`: `room` for ranks of one and two digits (they never fill it, whatever the
 * theme's font, so they are drawn as they are) and `tight` from 100 on, which leaves a gap
 * between the rank and what stands after it. A rank of three digits is squeezed to its room, so
 * `tight` is the room less the gap; a rank that is not known (shown as a dash) has the room.
 */
export function rankRoom(room: number, tight: number): string {
  return `(item.rank ?? 0) >= 100 ? ${tight} : ${room}`;
}

/**
 * The least a long mods text is squeezed to on a row, in width only so that its letters keep their
 * height: past it the end is cut and marked with an ellipsis. It is the least the text box checks
 * accept. A skin with mod icons draws icons instead of this text.
 */
export const MODS_TEXT_FLOOR = 0.56;

/** A name as the rows show it: cut to 14 characters with an ellipsis. */
export const SHORT_NAME = '{ellipsis(item.name, 14)}';

/**
 * A name as the rows write it. Usernames have at most 15 characters and are fitted by width (see
 * `nameFit`), so only a longer name (a player of a local replay) is cut, with an ellipsis.
 */
export const NAME_TEXT = '{ellipsis(item.name, 16)}';

/**
 * How a name is fitted into `room` px (a number or an expression): shrunk evenly, as far as 0.4,
 * so that a name of wide letters ends before the pp instead of running into it, and a name that
 * fits is written whole.
 */
export function nameFit(room: number | string): {
  readonly maxWidth: number | string;
  readonly shrink: 'both';
  readonly minShrink: number;
} {
  return { maxWidth: room, shrink: 'both', minShrink: 0.4 };
}

/** A row's value in the board's order as a text: its pp (`—` when unknown) or its score. */
const ROW_VALUE =
  "{var(--byPp) ? (item.pp == null ? '—' : thousands(item.pp)) : thousands(item.score)}";

/**
 * The width of a character in sizes of its font that a room is made for: a digit or a separator
 * of a wide font. A real font is narrower, so a text is never wider than the room made from it.
 */
const CHARACTER_WIDTH = 0.62;

/** The same for a label, whose letters are spaced by the theme's spacing (at most 0.08 em). */
export const LABEL_CHARACTER_WIDTH = CHARACTER_WIDTH + 0.08;

/**
 * How wide a text of `characters` characters (an expression) is at most, `size` px high, its
 * characters `width` of the size wide.
 */
export function widestOf(
  characters: string,
  size: number | string,
  width: number = CHARACTER_WIDTH,
): string {
  return `(${characters}) * ${width} * (${size})`;
}

/**
 * The variable a style declares for the room of its unit: `room` px (the unit and its gap) when
 * the board ranks by pp, none when it ranks by score. The style names it `unit`.
 */
export const unitVar = (room: number): string => `var(--byPp) ? ${room} : 0`;

/**
 * How much room a row's value takes: `room` px (an expression) for the value and its unit
 * together, of which the unit takes `var(--unit)`. A value is as wide as its characters ask for
 * (`size` px high), or shrunk to what is left, so a score of ten digits gives way instead of
 * pushing the name out. `maxWidth` is the value's limit, `taken` what the value and the unit take.
 */
export function valueFit(spec: { readonly size: number | string; readonly room: string }): {
  readonly maxWidth: string;
  readonly taken: string;
} {
  const digits = 'length(thousands(var(--byPp) ? item.pp ?? 0 : item.score))';
  return {
    maxWidth: `${spec.room} - var(--unit)`,
    taken: `min(${widestOf(digits, spec.size)} + var(--unit), ${spec.room})`,
  };
}

/**
 * A row's value with its `PP` unit after it (the unit only when ranking by pp), the two held at
 * the right edge `right` of the row: the unit ends there and the value ends `gap` before the
 * unit, or at the edge without it. The value is shrunk, evenly, to `maxWidth` when it is wider.
 */
export function valueColumn(spec: {
  readonly right: number | string;
  readonly gap: number;
  readonly maxWidth: string;
  readonly value: StyleNode;
  readonly unit: StyleNode;
}): StyleNode {
  return {
    type: 'group',
    id: 'value-column',
    width: spec.right,
    layout: { direction: 'row', gap: spec.gap, align: 'end' },
    children: [
      {
        ...spec.value,
        id: 'value',
        text: ROW_VALUE,
        align: 'right',
        ...nameFit(spec.maxWidth),
      },
      { ...spec.unit, id: 'unit', visible: 'var(--byPp)', align: 'right' },
    ],
  };
}

/**
 * The `leaderboard` element's root: nothing shows without the website's leaderboard. It is as
 * large as the box, or as `size` says (a pack that is scaled to fit its box).
 */
export function boardRoot(
  children: readonly StyleNode[],
  size: { readonly width: number | string; readonly height: number | string } = {
    width: 'box.width',
    height: 'box.height',
  },
): StyleNode[] {
  return [
    {
      type: 'group',
      id: 'board',
      visible: 'leaderboard.rows != null',
      width: size.width,
      height: size.height,
      children: [...children],
    },
  ];
}
