/**
 * The set's optional leaderboard style, the rank chase: the set's own board with chips that say
 * how far the play is behind the row above and ahead of the row below, in the value the board is
 * ranked by. The rows, the window and the options are the set's board (`leaderboard.ts`); this
 * file adds the chips, how they size with the rows and when they show.
 */

import type { StyleNode, StylePackManifest, StyleParam } from '../../types.ts';
import { FOLLOWING, ROW_TOP_VISIBILITY, WINDOW_ROWS } from '../leaderboard-follow.ts';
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

/** The row's value in the order the board is ranked by. */
const ROW_VALUE = '(var(--chaseByPp) ? item.pp : item.score)';

/** Which neighbour of the play's row a chip speaks of, and what its nodes are called. */
interface Side {
  /** An expression: true where the neighbour is above the play's row, so the chip says how far the play is behind it. */
  readonly above: string;
  /** Added to the ids of the chip's nodes (an id is used by one node only). */
  readonly suffix: string;
}

/** The chip of a row of the window, above or below the play's row as the row's slot says. */
const OF_ROW: Side = { above: 'item.slot < follow.liveSlot', suffix: '' };

/** The chip of the entry just below the play's row, drawn under the window. */
const OF_ENTRY_BELOW: Side = { above: 'false', suffix: '-below' };

/** The gap in one of the neighbour's values, never below 0 (a tie does not overtake). */
function gapIn(side: Side, value: string): string {
  return `max(0, (${side.above} ? 1 : -1) * (${value} - var(--chaseYou)))`;
}

/** The gap in the value the board is ranked by. */
function gapOf(side: Side): string {
  return gapIn(side, ROW_VALUE);
}

/** The gap is near: less than the `Near level` share of the play's own value. */
function nearOf(side: Side): string {
  return `${gapOf(side)} < var(--chaseYou) * var(--near) / 100`;
}

/** The options the chase adds to the set's leaderboard. */
const CHASE_PARAMS: readonly StyleParam[] = [
  {
    key: 'chips',
    kind: 'boolean',
    label: 'Chips',
    default: true,
    help: 'How far the play is behind the row above and ahead of the row below. Only while the list follows the player. Hidden when the rows are too small.',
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

/**
 * The gap as a chip writes it: pp with one decimal below 10 and with its thousands from there, a
 * score with its thousands below ten million and from there short as the rows write a score
 * (`12.3M`, `215M`, `1.05B`), so that no chip is wider than 100 px. One expression for each way,
 * the others empty: one for all would be longer than an expression may be.
 */
function gapText(shape: ChasePlain, side: Side): string {
  const pp = gapIn(side, 'item.pp');
  const score = gapIn(side, 'item.score');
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
  side: Side,
  spec: { readonly id: string; readonly right?: number; readonly colour: string },
): StyleNode {
  return {
    type: 'text',
    id: `${spec.id}${side.suffix}`,
    text: gapText(shape, side),
    ...(spec.right === undefined ? {} : { x: spec.right, align: 'right' }),
    y: 0,
    valign: 'middle',
    font: 'theme.numbers',
    size: shape.size,
    weight: `${nearOf(side)} ? ${shape.nearWeight} : ${shape.weight}`,
    colour: spec.colour,
    tabular: true,
  };
}

/** The arrow of a chip: up for the row above, down for the row below; one shape, its points turned over. */
function arrow(shape: ChasePlain, side: Side, colour: string): StyleNode {
  const { half } = shape.arrow;
  const rise = half * 0.7;
  // The base's side and the tip's: below and above the middle for the row above, the other way for the one below.
  const base = `(${side.above} ? ${rise} : ${-rise})`;
  const tip = `(${side.above} ? ${-rise} : ${rise})`;
  return {
    type: 'group',
    id: `chip-arrow${side.suffix}`,
    y: 0,
    width: 2 * half,
    children: [
      {
        type: 'polygon',
        id: `chip-arrow-shape${side.suffix}`,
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
 * What a chip is made of: a text with no colour that carries the plate, and the arrow and the
 * text standing on it, ending where the room on its right begins. Far, the chip of the row above
 * is in the accent and the one below on the set's raised plate; near, both are in the text
 * colour. Its size is the text's and the room either side of it. The nodes' places are the
 * chip's own: its middle line is 0 and its right edge is the group's origin.
 */
function chipParts(tokens: SetTokens, shape: ChasePlain, side: Side): StyleNode[] {
  const raised = platePalette(tokens).raised;
  const near = nearOf(side);
  const fill = `${near} ? theme.text : ${side.above} ? theme.accent : ${raised}`;
  const ink = `${near} ? ${plateInk('theme.text', shape.ink)} : ${side.above} ? ${plateInk('theme.accent', shape.ink)} : ${tokens.palette.neutral}`;
  // The text starts this far from the chip's left edge; the arrow is in the room before it.
  const textLeft = shape.padding * 2 - shape.right;
  const gap = textLeft - shape.arrow.x - shape.arrow.half;
  // More than the widest chip, so that the arrow and the text are never squeezed.
  const room = 200;
  return [
    {
      ...chipText(shape, side, { id: 'chip-plate', right: -shape.padding, colour: CLEAR }),
      y: 'var(--chipLift)',
      plate: {
        fill,
        radius: shape.radius,
        padding: [shape.padding, 0],
        height: 'var(--chipPlate)',
      },
    },
    {
      type: 'group',
      id: `chip-content${side.suffix}`,
      x: -shape.right - room,
      y: 'var(--chipLift)',
      width: room,
      layout: { direction: 'row', align: 'end', gap },
      children: [arrow(shape, side, ink), chipText(shape, side, { id: 'chip-gap', colour: ink })],
    },
  ];
}

/**
 * A chip is drawn while its value and the play's are both known and the rows leave room for it
 * (`chipFits`).
 */
const SHOWN = `var(--chips) and ${ROW_VALUE} != null and var(--chaseYou) != null and var(--chipFits)`;

/**
 * The variables of the chips' size. The tokens give the chip's size in the box of the built-in
 * layout preset; `chipScale` is what its group is scaled by (the preset's box is drawn larger than
 * the pack's own pixels). Above 8 rows the rows shrink (`--shrink`) and the chip with them: the
 * plate to the room the rows leave between their texts, less the clear space either side of it,
 * the text to at least `minSize`. `chipFits` is false where that plate would be lower than
 * `minHeight`.
 */
function chipVars(shape: ChasePlain): Record<string, string> {
  return {
    // What the rows leave between the ink of one row's texts and the next's, px of the preset's box.
    chipRoom: `(var(--rowHeight) - ${shape.inkSpan} * var(--shrink)) * ${LAYOUT_SCALE}`,
    chipHeight: `min(${shape.height}, var(--chipRoom) - ${2 * shape.clearance})`,
    chipFits: `var(--chipHeight) >= ${shape.minHeight}`,
    // How much of its full size the chip's text and its sides are drawn at.
    chipFactor: `max(${shape.minSize / shape.size}, var(--shrink))`,
    chipScale: `var(--chipFactor) / ${LAYOUT_SCALE}`,
    // The plate's height in the chip's own pixels, which the factor scales.
    chipPlate: 'var(--chipHeight) / var(--chipFactor)',
    // The chip's middle is `lift` px above the rows' edge, of the preset's box.
    chipLift: `-${shape.lift} * var(--shrink) / var(--chipFactor)`,
  };
}

/**
 * The chip of a row of the window, drawn while the row is a whole row from the play's (it fades
 * out as the two move apart, so no chip stands over a row that is passing the play's, and with
 * the row as it is faded at the top of the window): at the box's right edge, across the edge
 * between the two rows.
 */
function rowChip(tokens: SetTokens, shape: ChasePlain): StyleNode {
  return {
    type: 'repeat',
    id: 'chips',
    each: 'follow.rows',
    max: WINDOW_ROWS,
    item: {
      type: 'group',
      id: 'chip',
      visible: `${SHOWN} and ${OFF_ONE} < ${shape.fade}`,
      x: FIT_WIDTH,
      // Across the edge between the two rows: their tops are a row apart.
      y: '(item.slot + follow.liveSlot + 1) / 2 * var(--rowHeight)',
      scale: 'var(--chipScale)',
      origin: [0, 0],
      opacity: `clamp(1 - ${OFF_ONE} / ${shape.fade}, 0, 1) * item.fade * ${ROW_TOP_VISIBILITY}`,
      children: chipParts(tokens, shape, OF_ROW),
    },
  };
}

/**
 * How much of the chip under the play's row shows: the play's row is at the window's last slot
 * (no row of the window below it carries a chip), and it stands at a whole place. The last row
 * of the window but the play's is the row above the play or the one passing it, and its distance
 * from the play's row, `|slot - liveSlot|`, is 1 at a whole place and falls to 0 as the play
 * passes it; the shortfall from 1 is twice the play's distance from a whole place, on either
 * side. The chip fades out over that shortfall the way the row chips do over theirs.
 */
function belowOpacity(shape: ChasePlain): string {
  const still = `clamp(1 - (1 - abs(${APART})) / ${shape.fade}, 0, 1)`;
  const last = `clamp(1 - (follow.height - 1 - follow.liveSlot) / ${shape.fade}, 0, 1)`;
  return `${still} * ${last}`;
}

/**
 * The chip under the play's row when the row below it is outside the window, which a play that
 * stands at the window's last slot has: the board still has the entry, and the chip says how far
 * ahead of it the play is. It stands under the window (the window cuts what is not in it), at the
 * edge of the play's row. The entry is the first below the place the play's row shows: for the
 * last row of the window but the play's (the row above the play, or the one that has just passed
 * it) that is the one after it, or itself once it is below the play; its place in the whole list
 * is its place among the rows other than the play's, one on once it is past the play's real row.
 */
function entryBelowChip(tokens: SetTokens, shape: ChasePlain): StyleNode {
  const first = `(item.rank - (item.slot > follow.liveSlot ? 2 : 0))`;
  const place = `(${first} + (${first} >= var(--chaseLive) ? 1 : 0))`;
  return {
    type: 'repeat',
    id: 'chips-below',
    visible: FOLLOWING,
    each: 'slice(follow.rows, -2, -1)',
    max: 1,
    item: {
      type: 'group',
      id: 'chip-below-room',
      // The play's row's lower edge; while the row that is passing is arriving below the play it
      // is just above that edge, and the chip keeps clear of it by moving up half as far.
      y: `(follow.liveSlot + 1 - (item.slot > follow.liveSlot ? (1 - ${APART}) / 2 : 0)) * var(--rowHeight)`,
      opacity: belowOpacity(shape),
      children: [
        {
          type: 'repeat',
          id: 'chip-below-entry',
          each: `slice(leaderboard.rows, ${place}, ${place} + 1)`,
          max: 1,
          item: {
            type: 'group',
            id: 'chip-below',
            visible: SHOWN,
            x: FIT_WIDTH,
            scale: 'var(--chipScale)',
            origin: [0, 0],
            children: chipParts(tokens, shape, OF_ENTRY_BELOW),
          },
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
      // Where the play's row is in the whole list the board holds.
      chaseLive: "indexOf(leaderboard.rows, 'live')",
      ...chipVars(shape),
    },
    root: withChildIn(
      withChildIn(board.root, 'window', rowChip(tokens, shape)),
      'board',
      entryBelowChip(tokens, shape),
    ),
  };
}
