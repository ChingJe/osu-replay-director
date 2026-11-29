import type { StyleNode, StyleParam } from '../types.ts';

/** How many rows a leaderboard style shows (the live row is always one of them). */
export function rowsParam(fallback: number, max = 10, label = 'Rows'): StyleParam {
  return { key: 'rows', kind: 'number', label, default: fallback, min: 3, max, step: 1 };
}

/**
 * What the leaderboard ranks the play by; every leaderboard follows the first one's setting. A
 * new leaderboard ranks by pp; one stored without the option ranks by score
 * (`leaderboardOrderOf`).
 */
export const ORDER_PARAM: StyleParam = {
  key: 'order',
  kind: 'enum',
  label: 'Sort by',
  default: 'pp',
  choices: [
    { value: 'pp', label: 'pp' },
    { value: 'score', label: 'Score' },
  ],
};

/**
 * The variables the leaderboard styles share: the rows they draw (the first `rows`, with the
 * live row always among them) and whether the board ranks by pp.
 */
export const BOARD_VARS = {
  shown: "take(leaderboard.rows, var(--rows), 'live')",
  byPp: "(leaderboard.order ?? 'pp') == 'pp'",
} as const;

/** A name as the rows show it: cut to 14 characters with an ellipsis. */
export const SHORT_NAME = '{ellipsis(item.name, 14)}';

/** A row's value in the board's order: its pp (`—` when unknown) or its score. */
const ROW_VALUE =
  "{var(--byPp) ? (item.pp == null ? '—' : thousands(item.pp)) : thousands(item.score)}";

/**
 * A row's value with its `PP` unit after it (the unit only when ranking by pp), the two held at
 * the right edge `right` of the row: the unit ends there and the value ends `gap` before the
 * unit, or at the edge without it.
 */
export function valueColumn(spec: {
  readonly right: number | string;
  readonly gap: number;
  readonly value: StyleNode;
  readonly unit: StyleNode;
}): StyleNode {
  return {
    type: 'group',
    id: 'value-column',
    width: spec.right,
    layout: { direction: 'row', gap: spec.gap, align: 'end' },
    children: [
      { ...spec.value, id: 'value', text: ROW_VALUE, align: 'right' },
      { ...spec.unit, id: 'unit', visible: 'var(--byPp)', align: 'right' },
    ],
  };
}

/** The `leaderboard` element's root: nothing shows without the website's leaderboard. */
export function boardRoot(children: readonly StyleNode[]): StyleNode[] {
  return [
    {
      type: 'group',
      id: 'board',
      visible: 'leaderboard.rows != null',
      width: 'box.width',
      height: 'box.height',
      children: [...children],
    },
  ];
}
