import type { StyleNode, StylePackManifest, StyleParam } from '../../types.ts';
import { FOLLOWING, WINDOW_ROWS } from '../leaderboard-follow.ts';
import { BOARD_VARS } from '../leaderboard-shared.ts';
import { CLEAR } from '../shared.ts';
import { FIT_WIDTH } from './fit.ts';
import { LAYOUT_BOXES, SET_BOXES } from './geometry.ts';
import { leaderboardSet } from './leaderboard.ts';
import { platePalette, plateInk, setPackIdentity } from './tokens.ts';
import type { SetTokens } from './token-types.ts';
import type { ChasePlain } from './variant-token-types.ts';

/**
 * How much larger the built-in layout presets draw the leaderboard than its natural box: the
 * chips' sizes are those of that box, and they scale with the rows in any other.
 */
const LAYOUT_SCALE = LAYOUT_BOXES.leaderboard.height / SET_BOXES.leaderboard.height;

/** How many rows apart a row of the window is from the play's row. */
const APART = 'abs(item.slot - follow.liveSlot)';

/** How far that is from a whole row: a chip shows only while it is (almost) 0. */
const OFF_ONE = `abs(${APART} - 1)`;

/** The row is above the play's: its chip says how far the play has to go to pass it. */
const ABOVE = 'item.slot < follow.liveSlot';

/** The row's value in the order the board is ranked by. */
const ROW_VALUE = '(var(--chaseByPp) ? item.pp : item.score)';

/** The gap between the row and the play, never below 0 (a tie does not overtake). */
const GAP = `max(0, (${ABOVE} ? 1 : -1) * (${ROW_VALUE} - var(--chaseYou)))`;

/** The gap is near: less than the `Near level` share of the play's own value. */
const NEAR = `${GAP} < var(--chaseYou) * var(--near) / 100`;

/** The options the chase adds to the set's leaderboard. */
const CHASE_PARAMS: readonly StyleParam[] = [
  {
    key: 'chips',
    kind: 'boolean',
    label: 'Chips',
    default: true,
    help: 'How far the play is behind the row above it and ahead of the row below it. Only while the list follows the player.',
    enabledIf: FOLLOWING,
  },
  {
    key: 'near',
    kind: 'number',
    label: 'Near level',
    default: 1.5,
    min: 0.5,
    max: 10,
    step: 0.5,
    unit: '%',
    help: 'A gap below this share of the play’s own value is near: its chip turns bright.',
    enabledIf: `${FOLLOWING} and var(--chips)`,
  },
];

/** The gap in one of the row's values, never below 0 (a tie does not overtake). */
function gapIn(value: 'item.pp' | 'item.score'): string {
  return `max(0, (${ABOVE} ? 1 : -1) * (${value} - var(--chaseYou)))`;
}

/**
 * The gap as a chip writes it: pp with one decimal below 10 and with its thousands from there, a
 * score with its thousands below ten million and from there short as the rows write a score
 * (`12.3M`, `215M`, `1.05B`), so that no chip is wider than 100 px. One expression for each way,
 * the others empty: one for all would be longer than an expression may be.
 */
function gapText(shape: ChasePlain): string {
  const pp = gapIn('item.pp');
  const score = gapIn('item.score');
  return [
    `{var(--chaseByPp) ? (${pp} < 9.95 ? fixed(${pp}, 1) : thousands(${pp})) + '${shape.ppUnit}' : ''}`,
    `{var(--chaseByPp) or ${score} >= 9999500 ? '' : thousands(${score})}`,
    `{var(--chaseByPp) or ${score} < 9999500 or ${score} >= 999500000 ? '' : fixed(${score} / 1000000, ${score} < 99950000 ? 1 : 0) + 'M'}`,
    `{var(--chaseByPp) or ${score} < 999500000 ? '' : fixed(${score} / 1000000000, 2) + 'B'}`,
  ].join('');
}

/** A chip's text, vertically centred on the chip's middle line; ending at `right` when it is given. */
function chipText(
  shape: ChasePlain,
  spec: { readonly id: string; readonly right?: number; readonly colour: string },
): StyleNode {
  return {
    type: 'text',
    id: spec.id,
    text: gapText(shape),
    ...(spec.right === undefined ? {} : { x: spec.right, align: 'right' }),
    y: 0,
    valign: 'middle',
    font: 'theme.numbers',
    size: shape.size,
    weight: `${NEAR} ? ${shape.nearWeight} : ${shape.weight}`,
    colour: spec.colour,
    tabular: true,
  };
}

/** The arrow of a chip: up for the row above, down for the row below; one shape, its points turned over. */
function arrow(shape: ChasePlain, colour: string): StyleNode {
  const { half } = shape.arrow;
  const rise = half * 0.7;
  // The base's side and the tip's: below and above the middle for the row above, the other way for the one below.
  const base = `(${ABOVE} ? ${rise} : ${-rise})`;
  const tip = `(${ABOVE} ? ${-rise} : ${rise})`;
  return {
    type: 'group',
    id: 'chip-arrow',
    y: 0,
    width: 2 * half,
    children: [
      {
        type: 'polygon',
        id: 'chip-arrow-shape',
        x: half,
        fill: colour,
        points: [
          [-half, base],
          [half, base],
          [0, tip],
        ],
      },
    ],
  };
}

/**
 * The chip of a row of the window, drawn while the row is a whole row from the play's (it fades
 * out as the two move apart, so no chip stands over a row that is passing the play's): at the
 * box's right edge, across the edge between the two rows. Far, the chip of the row above is in
 * the accent and the one below on the set's raised plate; near, both are in the text colour.
 * Its size is the text's and the room either side of it: a text with no colour carries the
 * plate, and the arrow and the text stand on it, ending where its room on the right begins.
 */
function chip(tokens: SetTokens, shape: ChasePlain): StyleNode {
  const raised = platePalette(tokens).raised;
  const fill = `${NEAR} ? theme.text : ${ABOVE} ? theme.accent : ${raised}`;
  const ink = `${NEAR} ? ${plateInk('theme.text', shape.ink)} : ${ABOVE} ? ${plateInk('theme.accent', shape.ink)} : ${tokens.palette.neutral}`;
  // The text starts this far from the chip's left edge; the arrow is in the room before it.
  const textLeft = shape.padding * 2 - shape.right;
  const gap = textLeft - shape.arrow.x - shape.arrow.half;
  // More than the widest chip, so that the arrow and the text are never squeezed.
  const room = 200;
  return {
    type: 'repeat',
    id: 'chips',
    each: 'follow.rows',
    max: WINDOW_ROWS,
    item: {
      type: 'group',
      id: 'chip',
      visible: `var(--chips) and ${ROW_VALUE} != null and var(--chaseYou) != null and ${OFF_ONE} < ${shape.fade}`,
      x: FIT_WIDTH,
      // Across the edge between the two rows: their tops are a row apart.
      y: '(item.slot + follow.liveSlot + 1) / 2 * var(--rowHeight)',
      scale: 1 / LAYOUT_SCALE,
      origin: [0, 0],
      opacity: `clamp(1 - ${OFF_ONE} / ${shape.fade}, 0, 1) * item.fade`,
      children: [
        {
          ...chipText(shape, { id: 'chip-plate', right: -shape.padding, colour: CLEAR }),
          y: -shape.lift,
          plate: {
            fill,
            radius: shape.radius,
            padding: [shape.padding, 0],
            height: shape.height,
          },
        },
        {
          type: 'group',
          id: 'chip-content',
          x: -shape.right - room,
          y: -shape.lift,
          width: room,
          layout: { direction: 'row', align: 'end', gap },
          children: [arrow(shape, ink), chipText(shape, { id: 'chip-gap', colour: ink })],
        },
      ],
    },
  };
}

/**
 * `nodes` with `child` added at the end of the children of the node `id`, wherever it is; an error
 * when there is no such node, so that a board drawn another way does not lose its chips unseen.
 * @internal Used by the tests of the rank chase.
 */
export function withChildIn(
  nodes: readonly StyleNode[],
  id: string,
  child: StyleNode,
): StyleNode[] {
  let found = false;
  const add = (list: readonly StyleNode[]): StyleNode[] =>
    list.map((node) => {
      const children = node.children as StyleNode[] | undefined;
      if (children === undefined) return node;
      if (node.id === id) found = true;
      return { ...node, children: node.id === id ? [...children, child] : add(children) };
    });
  const added = add(nodes);
  if (!found) throw new Error(`The set's leaderboard has no group "${id}" to add the chips to.`);
  return added;
}

/**
 * The set's leaderboard with two chips at the play's row while it follows the play: how far the
 * play is behind the row above (up) and ahead of the row below (down), in the value the board is
 * ranked by. The rows are the set's own, unchanged; the chips stand in the window, over the edges
 * between rows.
 */
export function rankChaseSet(tokens: SetTokens, shape: ChasePlain): StylePackManifest {
  const board = leaderboardSet(tokens);
  const { styleId, name } = setPackIdentity(tokens, 'leaderboard', {
    id: 'chase',
    name: 'Rank chase',
  });
  return {
    ...board,
    id: `builtin:${styleId}`,
    name,
    description: `${board.description} Two chips at the play's row say how far it is behind the row above and ahead of the row below.`,
    params: [...(board.params ?? []), ...CHASE_PARAMS],
    vars: {
      ...board.vars,
      chaseByPp: BOARD_VARS.byPp,
      // The play's value as its row writes it: the pp gliding to each new value, or the score.
      chaseYou: 'var(--chaseByPp) ? var(--glide) : score',
    },
    root: withChildIn(board.root, 'window', chip(tokens, shape)),
  };
}
