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

/**
 * Whether a row writes its mods: the style's `Show mods` is on and the row has some. A row with
 * none leaves no room for them.
 */
export const ROW_MODS_SHOWN = "var(--showMods) and item.mods != ''";

/**
 * A name as the rows write it. Usernames have at most 15 characters and are fitted by width (see
 * `nameFit`), so only a longer name (a player of a local replay) is cut, with an ellipsis.
 */
export const NAME_TEXT = '{ellipsis(item.name, 16)}';

/** The least a name is shrunk to, as a share of its size. */
export const NAME_MIN_SHRINK = 0.4;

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
  return { maxWidth: room, shrink: 'both', minShrink: NAME_MIN_SHRINK };
}

/** A row's value in the board's order as a text: its pp (`—` when unknown) or its score. */
const ROW_VALUE =
  "{var(--byPp) ? (item.pp == null ? '—' : thousands(item.pp)) : thousands(item.score)}";

/** The gap kept between a name (or a line of text) and what follows it on the row, in pixels. */
export const TEXT_GAP = 8;

/**
 * A name (or the second line of a row) that ends before the node `node` of its row, as that node
 * is drawn, `gap` px short of it: the engine measures both, and the text is shrunk, evenly, as far
 * as its least size, when it has less room than it asks for. A text that has the room is drawn as
 * it is.
 */
export function endsBefore(node: string, gap: number | string = TEXT_GAP) {
  return { endBefore: { node, gap }, shrink: 'both', minShrink: NAME_MIN_SHRINK } as const;
}

/** The share of the room of a row's texts a value of more than nine digits has at most. */
const LONG_VALUE_SHARE = 0.33;

/** The characters of a score of nine digits with its separators: a longer value is drawn smaller. */
export const FULL_SIZE_CHARACTERS = 11;

/**
 * The most a row's value is wide, for a row whose texts have `room` px (an expression): the room,
 * so a value of up to nine digits is drawn at its size whatever the font, and a longer one (a
 * score of ten digits) a third of it, which leaves the name beside it, at its least size, room.
 * With `reserve` px (a number or an expression) the value leaves that much of the room to the
 * texts beside it, for a row so narrow that a value as wide as its room would leave them none.
 */
export function valueLimit(room: string, reserve: number | string = 0): string {
  const length = 'length(thousands(var(--byPp) ? item.pp ?? 0 : item.score))';
  const share = `(${room}) * (${length} > ${FULL_SIZE_CHARACTERS} ? ${LONG_VALUE_SHARE} : 1)`;
  return `max(8, ${reserve === 0 ? share : `min(${share}, (${room}) - (${reserve}))`})`;
}

/**
 * A row's value with its `PP` unit after it (the unit only when ranking by pp), the two held at
 * the right edge `right` of the row: the unit ends there and the value ends `gap` before the
 * unit, or at the edge without it. The value is shrunk, evenly, to `maxWidth` when it is wider.
 * The nodes of `lead` stand before the value, in the same row.
 */
export function valueColumn(spec: {
  readonly right: number | string;
  readonly gap: number;
  readonly maxWidth: string;
  readonly value: StyleNode;
  readonly unit: StyleNode;
  /** Nodes that stand before the value in the same row, `gap` apart (the mods of a row). */
  readonly lead?: readonly StyleNode[];
}): StyleNode {
  return {
    type: 'group',
    id: 'value-column',
    width: spec.right,
    layout: { direction: 'row', gap: spec.gap, align: 'end' },
    children: [
      ...(spec.lead ?? []),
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
