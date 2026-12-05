/**
 * Which values of a row a clip can type: those the clip's own style shows, and always the value
 * the list is ranked by (it decides where the row stands and what place the play has, whether or
 * not the style writes it). Typing a value the style does not show would change nothing, so the
 * inspector greys it; what was typed for it before stays with the clip and is drawn again in a
 * style that shows it.
 *
 * What a style shows is told from the names its pack reads (`style-packs/row-reads.ts`), which is
 * the same for every play and every value of its options; for a leaderboard it also depends on
 * the order the board is in fact ranked by. It is worked out once for a style and an order. Where
 * nothing says what draws the clip (its style is not installed, or is not made of a pack) every
 * value can be typed: a value is greyed only when it is certain to change nothing.
 */

import {
  BOARD_ROW_FIELDS,
  TOP_PLAY_FIELDS,
  boardRowFieldsRead,
  topPlayFieldsRead,
} from '../style-packs/row-reads.ts';
import type { BoardRowField, TopPlayField } from '../style-packs/row-reads.ts';
import { resolveStyle } from '../styles/registry.ts';
import type { StyleDefinition, StyleRegistry } from '../styles/registry.ts';
import type { LeaderboardOrder } from '../widgets/widget-data.ts';

const ALL_BOARD_ROW_FIELDS: ReadonlySet<BoardRowField> = new Set(BOARD_ROW_FIELDS);
const ALL_TOP_PLAY_FIELDS: ReadonlySet<TopPlayField> = new Set(TOP_PLAY_FIELDS);

/** The value the best scores of a card are ranked by. */
const TOP_PLAYS_ORDER: TopPlayField = 'pp';

/** The values of a leaderboard's row a clip in each style can type, by the order of the board. */
const boardFields = new WeakMap<
  StyleDefinition,
  Partial<Record<LeaderboardOrder, ReadonlySet<BoardRowField>>>
>();
/** The values of a best score a clip in each style can type. */
const topPlayFields = new WeakMap<StyleDefinition, ReadonlySet<TopPlayField>>();

/**
 * The style `styleId` of `type` when it is certain what it draws: installed, of that type and
 * made of a pack; null otherwise (a clip whose style is missing is drawn in another one).
 */
function knownStyle(
  styles: StyleRegistry,
  type: 'leaderboard' | 'results',
  styleId: string,
): StyleDefinition | null {
  const { style, warning } = resolveStyle(styles, type, styleId);
  return style !== null && warning === null && style.reads !== undefined ? style : null;
}

/**
 * The values of a row that a leaderboard clip drawn in the style `styleId` can type, on a board
 * ranked by `order`: the order the rows are in fact ranked by (`LeaderboardSource.order`), which
 * is not always the one the clip asks for. The same set for the same style and order.
 * @internal Only its tests call it so far.
 */
export function boardRowFieldsOf(
  styles: StyleRegistry,
  styleId: string,
  order: LeaderboardOrder,
): ReadonlySet<BoardRowField> {
  const style = knownStyle(styles, 'leaderboard', styleId);
  if (style === null) return ALL_BOARD_ROW_FIELDS;
  const known = boardFields.get(style) ?? {};
  let fields = known[order];
  if (fields === undefined) {
    const ranked: BoardRowField = order === 'pp' ? 'pp' : 'score';
    const read = new Set<BoardRowField>(boardRowFieldsRead(style.reads!, order)).add(ranked);
    // In the order the values are listed in.
    fields = new Set(BOARD_ROW_FIELDS.filter((field) => read.has(field)));
    boardFields.set(style, { ...known, [order]: fields });
  }
  return fields;
}

/**
 * The values of a best score that a results card drawn in the style `styleId` can type. The same
 * set for the same style.
 * @internal Only its tests call it so far.
 */
export function topPlayFieldsOf(styles: StyleRegistry, styleId: string): ReadonlySet<TopPlayField> {
  const style = knownStyle(styles, 'results', styleId);
  if (style === null) return ALL_TOP_PLAY_FIELDS;
  let fields = topPlayFields.get(style);
  if (fields === undefined) {
    const read = new Set<TopPlayField>(topPlayFieldsRead(style.reads!)).add(TOP_PLAYS_ORDER);
    fields = new Set(TOP_PLAY_FIELDS.filter((field) => read.has(field)));
    topPlayFields.set(style, fields);
  }
  return fields;
}

/** What tells whether a value of a row can be typed besides the clip's style: the row itself. */
interface TypedRow {
  /** Whether the row's grade is the band of the accuracy it shows (`RowEntry.gradeFollowsAccuracy`). */
  readonly gradeFollowsAccuracy: boolean;
}

/**
 * Whether the value `field` of `row` can be typed in a clip whose style gives `fields` (see
 * {@link boardRowFieldsOf}, {@link topPlayFieldsOf}): the clip's style shows it. The accuracy of a
 * row whose grade follows its accuracy can be typed where the grade is shown, as it changes the
 * grade that is drawn.
 * @internal Only its tests call it so far.
 */
export function rowFieldEditable(
  fields: ReadonlySet<string>,
  field: string,
  row: TypedRow,
): boolean {
  return (
    fields.has(field) || (field === 'accuracy' && row.gradeFollowsAccuracy && fields.has('grade'))
  );
}

/**
 * Whether the value `field` can be typed for a row selected in several clips at once (`rows`:
 * the row in each clip, with the values that clip can type): in any of them. The value typed is
 * written to every one of the clips; those whose style does not show it keep it for a style that
 * does.
 * @internal Only its tests call it so far.
 */
export function rowFieldEditableInAny(
  rows: readonly { readonly fields: ReadonlySet<string>; readonly row: TypedRow }[],
  field: string,
): boolean {
  return rows.some((entry) => rowFieldEditable(entry.fields, field, entry.row));
}
