/**
 * What the leaderboards of the sets add to follow the play (`follow` of a style pack): the three
 * options, the window that holds the rows that are in view, the three dots that stand for the
 * scores between the last one the website gave and a player whose place is not known, and how
 * the rows fade at the top of the list. The window and the fixed top rows are two lists in one
 * pack, one of them visible: the fixed list is what the pack drew before it could follow.
 */

import type { StyleNode, StyleParam, StylePackManifest } from '../../types.ts';

/** The expression that tells the window shows (the `List` option). */
export const FOLLOWING = "var(--listMode) == 'follow'";

/** The expression that tells the fixed top rows show. */
export const FIXED_TOP = "var(--listMode) == 'top'";

/** Whether the rows follow the play or are the first of the list. */
export const LIST_MODE_PARAM: StyleParam = {
  key: 'listMode',
  kind: 'enum',
  label: 'List',
  default: 'follow',
  choices: [
    { value: 'follow', label: 'Follow player' },
    { value: 'top', label: 'Fixed top' },
  ],
};

/** Where the player's row stands while the list scrolls. */
export const ANCHOR_PARAM: StyleParam = {
  key: 'anchor',
  kind: 'enum',
  label: 'Player position',
  default: 'bottom',
  choices: [
    { value: 'bottom', label: 'Bottom' },
    { value: 'second', label: '2nd from bottom' },
    { value: 'middle', label: 'Middle' },
  ],
  enabledIf: FOLLOWING,
};

/** How long a change of the player's place of a few places takes to scroll. */
export const SCROLL_TIME_PARAM: StyleParam = {
  key: 'scrollTime',
  kind: 'number',
  label: 'Scroll time',
  default: 300,
  min: 0,
  max: 1000,
  step: 50,
  unit: 'ms',
  enabledIf: FOLLOWING,
};

/** The three options, in the order the inspector lists them. */
export const FOLLOW_PARAMS: readonly StyleParam[] = [
  LIST_MODE_PARAM,
  ANCHOR_PARAM,
  SCROLL_TIME_PARAM,
];

/**
 * The window of a pack that follows. With the fixed top rows (the `List` option) it has no rows:
 * a window that is not asked for is not worked out.
 */
export const FOLLOW_DECLARATION: NonNullable<StylePackManifest['follow']> = {
  rows: `${FOLLOWING} ? var(--rows) : null`,
  anchor: 'var(--anchor)',
  duration: 'var(--scrollTime)',
};

/** The rows a window holds at most: its rows and a part of one at each end (the shown rows' most is 12). */
const WINDOW_ROWS = 14;

/**
 * How visible a row of the window is: the fade `item.fade` has (rows fade out below the window and
 * under the player's row), a row leaving at the top fades with its part that is left, and while
 * the list is scrolled the row at the top is dimmed to 45 % so that the top of the list does not
 * look like its first row. The player's row stays as it is.
 */
export const WINDOW_ROW_OPACITY =
  'item.live ? 1 : item.fade * (item.slot < 0 ? 1 + item.slot : 1) * (1 - 0.55 * follow.scrolled * clamp(1 - item.slot, 0, 1))';

/** `node` and all it holds with `suffix` added to the id of each (an id is used by one node only). */
export function withIdSuffix(node: StyleNode, suffix: string): StyleNode {
  const copy: StyleNode = { ...node };
  if (typeof node.id === 'string') copy.id = `${node.id}${suffix}`;
  if (Array.isArray(node.children)) {
    copy.children = (node.children as StyleNode[]).map((child) => withIdSuffix(child, suffix));
  }
  if (node.item !== undefined && typeof node.item === 'object' && node.item !== null) {
    copy.item = withIdSuffix(node.item as StyleNode, suffix);
  }
  return copy;
}

/**
 * The three dots that stand for the scores between the last one the website gave and the player,
 * in a content group like a row's (`content`'s box, which the row's shrink scales): `x` is the
 * middle of the column they stand in (a number or an expression), `colour` an expression. They are at the break's place in
 * the window and fade in with how unknown the player's place is.
 */
function breakDots(spec: {
  readonly left: number;
  readonly height: number;
  readonly x: number | string;
  readonly colour: string;
}): StyleNode {
  const radius = 1.8;
  const step = 8;
  return {
    type: 'group',
    id: 'break',
    x: spec.left,
    // The break takes the row's place; its content is at the same offset in it as a row's.
    y: 'follow.gap.slot * var(--rowHeight) + var(--contentTop)',
    width: 'var(--contentWidth)',
    height: spec.height,
    scale: 'var(--shrink)',
    origin: [0, 0],
    opacity: 'follow.gap.opacity * 0.75',
    children: [-1, 0, 1].map((at): StyleNode => ({
      type: 'ellipse',
      id: `break-dot-${at + 1}`,
      x: typeof spec.x === 'number' ? spec.x - radius : `(${spec.x}) - ${radius}`,
      y: spec.height / 2 + at * step - radius,
      width: 2 * radius,
      height: 2 * radius,
      fill: spec.colour,
    })),
  };
}

/**
 * The window of a pack that follows: a group as high as the rows in view that cuts what leaves
 * it, holding the break and the rows. `rowChildren` is what a row holds, without the ids that
 * the fixed rows have (they get `-follow` after them).
 */
export function followWindow(
  rowChildren: readonly StyleNode[],
  dots: Parameters<typeof breakDots>[0],
): StyleNode {
  return {
    type: 'group',
    id: 'window',
    visible: FOLLOWING,
    width: 'box.width',
    height: 'follow.height * var(--rowHeight)',
    clip: true,
    children: [
      breakDots(dots),
      {
        type: 'repeat',
        id: 'rows-follow',
        each: 'follow.rows',
        max: WINDOW_ROWS,
        item: {
          type: 'group',
          id: 'row-follow',
          y: 'item.slot * var(--rowHeight)',
          width: 'box.width',
          height: 'var(--rowHeight)',
          opacity: WINDOW_ROW_OPACITY,
          children: rowChildren.map((child) => withIdSuffix(child, '-follow')),
        },
      },
    ],
  };
}
