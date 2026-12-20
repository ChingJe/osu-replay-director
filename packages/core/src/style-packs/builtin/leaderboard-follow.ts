/**
 * What a built-in leaderboard adds to follow the play (`follow` of a style pack): the three
 * options, the window that holds the rows that are in view, the three dots that stand for the
 * scores below the last one the board lists and a player whose place is not known, and how
 * the rows fade at the top of the list. The window and the fixed top rows are two lists in one
 * pack, one of them visible: the fixed list is what the pack drew before it could follow.
 */

import { FOLLOW_ANCHORS } from '../follow-names.ts';
import type { FollowAnchor } from '../follow-names.ts';
import type { StyleNode, StyleParam, StylePackManifest } from '../types.ts';

/** The expression that tells the window shows (the `List` option). */
export const FOLLOWING = "var(--listMode) == 'follow'";

/** The expression that tells the fixed top rows show. */
export const FIXED_TOP = "var(--listMode) == 'top'";

/** How many rows high the list is: the window's, or the fixed top rows' (a variable `listRows`). */
export const LIST_ROWS = `${FOLLOWING} ? follow.height : length(var(--shown))`;

/** Whether the rows follow the play or are the first of the list. */
const LIST_MODE_PARAM: StyleParam = {
  key: 'listMode',
  kind: 'enum',
  label: 'List',
  default: 'follow',
  choices: [
    { value: 'follow', label: 'Follow player' },
    { value: 'top', label: 'Fixed top' },
  ],
};

const ANCHOR_LABELS: Readonly<Record<FollowAnchor, string>> = {
  bottom: 'Bottom',
  second: '2nd from bottom',
  middle: 'Middle',
};

/** Where the player's row stands while the list scrolls. */
const ANCHOR_PARAM: StyleParam = {
  key: 'anchor',
  kind: 'enum',
  label: 'Player position',
  default: 'bottom',
  choices: FOLLOW_ANCHORS.map((value) => ({ value, label: ANCHOR_LABELS[value] })),
  enabledIf: FOLLOWING,
};

/** How long a change of the player's place of a few places takes to scroll. */
const SCROLL_TIME_PARAM: StyleParam = {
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
export const WINDOW_ROWS = 14;

/**
 * How much of a non-live row of the window shows at the top: a row leaving at the top fades with
 * its part that is left, and while the list is scrolled the row at the top is dimmed to 45 % so
 * that the top of the list does not look like its first row. What stands beside a row (a chip)
 * is as visible as the row is, so it multiplies its own opacity by this.
 */
export const ROW_TOP_VISIBILITY =
  '(item.slot < 0 ? 1 + item.slot : 1) * (1 - 0.55 * follow.scrolled * clamp(1 - item.slot, 0, 1))';

/**
 * How visible a row of the window is: the fade `item.fade` has (rows fade out below the window and
 * under the player's row) and `ROW_TOP_VISIBILITY`. The player's row stays as it is.
 */
const WINDOW_ROW_OPACITY = `item.live ? 1 : item.fade * ${ROW_TOP_VISIBILITY}`;

/** `node` and all it holds with `suffix` added to the id of each (an id is used by one node only). */
function withIdSuffix(node: StyleNode, suffix: string): StyleNode {
  const copy: StyleNode = { ...node };
  if (typeof node.id === 'string') copy.id = `${node.id}${suffix}`;
  const ends = node.endBefore as { node: string } | undefined;
  if (ends !== undefined) copy.endBefore = { ...ends, node: `${ends.node}${suffix}` };
  if (Array.isArray(node.children)) {
    copy.children = (node.children as StyleNode[]).map((child) => withIdSuffix(child, suffix));
  }
  if (node.item !== undefined && typeof node.item === 'object' && node.item !== null) {
    copy.item = withIdSuffix(node.item as StyleNode, suffix);
  }
  return copy;
}

/**
 * The three dots that stand for the scores below the last one the board lists, above the player,
 * in a group the size of a row's content (`width` by `height`) at `left` and `top`, which is
 * where the break is in the window (`top` reads `follow.gap.slot`). `x` is the middle of the
 * column they stand in, `colour` an expression; `scale` (an expression) shrinks the group about
 * its top left corner as the rows it stands for are. The dots fade in with how unknown the
 * player's place is.
 */
export function breakDots(spec: {
  readonly left: number | string;
  readonly top: string;
  readonly width: number | string;
  readonly height: number | string;
  readonly x: number | string;
  readonly colour: string;
  readonly scale?: string;
}): StyleNode {
  const radius = 1.8;
  const step = 8;
  const middle = (at: number): number | string =>
    typeof spec.height === 'number'
      ? spec.height / 2 + at * step - radius
      : `(${spec.height}) / 2 + ${at * step - radius}`;
  return {
    type: 'group',
    id: 'break',
    x: spec.left,
    y: spec.top,
    width: spec.width,
    height: spec.height,
    ...(spec.scale === undefined ? {} : { scale: spec.scale, origin: [0, 0] }),
    opacity: 'follow.gap.opacity * 0.75',
    children: [-1, 0, 1].map((at): StyleNode => ({
      type: 'ellipse',
      id: `break-dot-${at + 1}`,
      x: typeof spec.x === 'number' ? spec.x - radius : `(${spec.x}) - ${radius}`,
      y: middle(at),
      width: 2 * radius,
      height: 2 * radius,
      fill: spec.colour,
    })),
  };
}

/**
 * The window of a pack that follows: a group (`window` holds its place and size: the height is
 * what the rows in view make) that cuts what leaves it, holding the break and the rows. `row` is
 * where and how big a row's group is (its `y` reads `item.slot`), `rowChildren` what a row holds,
 * without the ids that the fixed rows have (they get `-follow` after them).
 */
export function followWindow(spec: {
  readonly window: Readonly<Record<string, number | string>>;
  readonly row: Readonly<Record<string, number | string>>;
  readonly rowChildren: readonly StyleNode[];
  readonly dots: StyleNode;
}): StyleNode {
  return {
    type: 'group',
    id: 'window',
    visible: FOLLOWING,
    ...spec.window,
    clip: true,
    children: [
      spec.dots,
      {
        type: 'repeat',
        id: 'rows-follow',
        each: 'follow.rows',
        max: WINDOW_ROWS,
        item: {
          type: 'group',
          id: 'row-follow',
          ...spec.row,
          opacity: WINDOW_ROW_OPACITY,
          children: spec.rowChildren.map((child) => withIdSuffix(child, '-follow')),
        },
      },
    ],
  };
}
