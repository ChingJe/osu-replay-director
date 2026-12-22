/**
 * Boards and readings for the tests of Arc's Rank chase: a leaderboard of hand-written rows that
 * follows the play, the chips a frame draws (where, how visible, in what colour, saying what),
 * and where the ink of the frame's other texts is, measured with the real fonts.
 */
import { expect } from 'vitest';
import { LAYOUT_BOXES } from '../src/style-packs/builtin/sets/geometry.ts';
import { VARIANT_MANIFESTS } from '../src/style-packs/builtin/sets/index.ts';
import { ARC_THEME } from '../src/theme/theme.ts';
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
import { boxesOfIds } from '../../../test-support/frame-node-boxes.ts';
import { checkTextBoxes } from '../../../test-support/frame-text-boxes.ts';
import { IDENTITY, compose, corners, own } from '../../../test-support/frame-affine.ts';
import type { Map2 } from '../../../test-support/frame-affine.ts';
import type {
  FrameNode,
  GroupFrame,
  PolygonFrame,
  TextFrame,
} from '../src/style-packs/run/frame-types.ts';
import type { TextMeasurer } from '../src/style-packs/run/text-measure.ts';
import { colourOfHex } from '../src/style-packs/run/values.ts';
import type { Item, Value } from '../src/style-packs/run/values.ts';
import { START, state } from './set-pack-draw.ts';
import { frameIn } from './set-pack-states.ts';
import type { PackState } from './set-pack-states.ts';

export const CHASE = VARIANT_MANIFESTS.find(
  (manifest) => manifest.id === 'builtin:leaderboard.arc-chase',
)!;

/** The board as the built-in layout preset draws it, measured with the real fonts. */
export const BOX = {
  width: LAYOUT_BOXES.leaderboard.width,
  height: LAYOUT_BOXES.leaderboard.height,
};
const MEASURER = fontMeasurer(ARC_THEME.fonts);
export const real = (at: PackState): PackState => ({ ...at, box: BOX, measurer: MEASURER });

/** What the rank chase draws in a state, at `time` if given. */
export const draw = (at: PackState, time?: number): FrameNode[] =>
  frameIn(CHASE, at, ARC_THEME, time);

/** The chips of a frame that show at all, and the one that says how far behind (up) or ahead (down). */
export const shownChips = (nodes: readonly FrameNode[]): DrawnChip[] =>
  chipsOf(nodes).filter((chip) => chip.opacity > 0);
export const upChip = (nodes: readonly FrameNode[]) => shownChips(nodes).find((chip) => chip.up);
export const downChip = (nodes: readonly FrameNode[]) => shownChips(nodes).find((chip) => !chip.up);

/** A row of the website's board, or the play's (`live`). */
function row(
  name: string,
  rank: number | null,
  pp: number | null,
  score: number,
  live = false,
): Item {
  return {
    rank,
    'rank.text': rank === null ? '—' : String(rank),
    name,
    avatar: null,
    pp,
    score,
    'score.total': score,
    accuracy: 0.98,
    'combo.max': 900,
    'count.miss': 0,
    mods: 'HD',
    grade: 'S',
    'grade.colour': colourOfHex('#f1c94a'),
    'accuracy.text': '98.00',
    live,
  };
}

/**
 * A board ranked by `order` that follows the play: the rows `above` it (best first), the play
 * with `you` (its pp, or its score), the rows `below` it. Each other row is given as its value
 * in the order; the other value is made up to keep the same order.
 */
export function chaseBoard(
  order: 'pp' | 'score',
  above: readonly number[],
  you: number | null,
  below: readonly number[],
  more: Partial<PackState> = {},
): PackState {
  const other = (index: number): number =>
    order === 'pp' ? 9_000_000 - index * 10_000 : 700 - index;
  const make = (value: number, index: number, name: string, live = false): Item =>
    order === 'pp'
      ? row(name, index + 1, live ? you : value, other(index), live)
      : row(name, index + 1, live ? 400 : other(index), value, live);
  const rows = [
    ...above.map((value, index) => make(value, index, `Rival ${index + 1}`)),
    make(you ?? 0, above.length, 'Player', true),
    ...below.map((value, index) =>
      make(value, above.length + 1 + index, `Rival ${above.length + 1 + index}`),
    ),
  ];
  const own: Record<string, Value> =
    order === 'pp' ? { pp: you, score: 6_000_000 } : { score: you ?? 0 };
  return state('normal', {
    places: [[START, above.length]],
    ...more,
    values: { 'leaderboard.rows': rows, 'leaderboard.order': order, ...own, ...more.values },
    params: { listMode: 'follow', ...more.params },
  });
}

/** A chip as drawn: its box in the frame's pixels, how visible it is, what it says and its colours. */
export interface DrawnChip {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
  /** Its opacity, with the opacities of the groups it is in. */
  readonly opacity: number;
  /** Whether the arrow points up: the chip of the row above the play's. */
  readonly up: boolean;
  readonly text: string;
  readonly fill: unknown;
  readonly ink: unknown;
  readonly weight: number;
  /** Where the chip stands in the window, px of the pack (see `rowsApart`). */
  readonly y: number;
  /** Whether it is the chip under the window, of the entry below the play's row. */
  readonly underWindow: boolean;
  /** How high its text is drawn, px of the frame. */
  readonly textHeight: number;
}

/** The chips of `nodes`, with where they are in the frame's pixels. */
export function chipsOf(
  nodes: readonly FrameNode[],
  map: Map2 = IDENTITY,
  opacity = 1,
): DrawnChip[] {
  return nodes.flatMap((node) => {
    const here = compose(map, own(node));
    const shown = opacity * node.opacity;
    if (node.type !== 'group') return [];
    if (node.id !== 'chip' && node.id !== 'chip-below') return chipsOf(node.children, here, shown);
    // The chip under the window has the ids of the others with `-below` after them.
    const end = node.id === 'chip' ? '' : '-below';
    const plateText = node.children.find((child) => child.id === `chip-plate${end}`) as TextFrame;
    const content = node.children.find((child) => child.id === `chip-content${end}`) as GroupFrame;
    const gap = content.children.find((child) => child.id === `chip-gap${end}`) as TextFrame;
    const arrow = (content.children.find((child) => child.id === `chip-arrow${end}`) as GroupFrame)
      .children[0] as PolygonFrame;
    const plate = plateText.plate!;
    const textMap = compose(compose(here, own(content)), own(gap));
    const [x0, y0, x1, y1] = corners(compose(here, own(plateText)), [
      [plate.x, plate.y],
      [plate.x + plate.width, plate.y + plate.height],
    ]);
    return [
      {
        x0,
        y0,
        x1,
        y1,
        opacity: shown,
        up: arrow.points[5]! < 0,
        text: gap.text,
        fill: plate.fill,
        ink: gap.colour,
        weight: gap.weight,
        y: node.y,
        underWindow: end !== '',
        textHeight: gap.size * Math.hypot(textMap.c, textMap.d),
      },
    ];
  });
}

/** The groups of the rows of the window, and the one of the play. */
export function windowRows(nodes: readonly FrameNode[]): {
  rows: GroupFrame[];
  live: GroupFrame;
} {
  const rows = (find(nodes, 'rows-follow') as GroupFrame).children as GroupFrame[];
  const live = rows.find((group) => texts(group).includes('Player'))!;
  return { rows, live };
}

/** How many rows apart the row of a chip that stands at `chipY` is from the play's row. */
export function rowsApart(chipY: number, live: GroupFrame): number {
  // A chip stands halfway between the play's row's top and its neighbour's bottom: the middle of
  // the two rows' tops, a row lower.
  const liveSlot = live.y / live.height;
  return Math.abs((2 * chipY) / live.height - 2 * liveSlot - 1);
}

function find(nodes: readonly FrameNode[], id: string): FrameNode | undefined {
  for (const node of nodes) {
    if (node.id === id) return node;
    const found = node.type === 'group' ? find(node.children, id) : undefined;
    if (found !== undefined) return found;
  }
  return undefined;
}

function texts(group: GroupFrame): string[] {
  return group.children.flatMap((child) =>
    child.type === 'text' ? [child.text] : child.type === 'group' ? texts(child) : [],
  );
}

/** A box of ink: a text's, in the frame's pixels. */
export interface Ink {
  readonly id: string | null;
  readonly text: string;
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

/** Lower-case letters that reach neither over the x-height nor under the baseline. */
const SHORT = /[acemnorsuvwxz]/g;
/**
 * Letters and signs that stay under the capital height though the checker's flat set (`FLAT_GLYPHS`)
 * does not list them: the descending letters, the comma and the dashes. Each is measured as `x`;
 * one that descends is then still held down to the font's depth by `DESCENDING`.
 */
const LOW_SIGNS = /[gpqy,—–]/g;
/** Letters and signs that reach under the baseline. */
const DESCENDING = /[gjpqy,;()/]/;

/**
 * Where the ink of each text of `frame` (other than the chips') is, measured with `measurer`:
 * across, the text's box; down, from the capital height of the letters to the baseline, or to the
 * font's depth under it for a text with a letter that descends. A text with a letter that reaches
 * higher than a capital (an ascender, an accent) is held by its whole font box.
 */
export function inkOf(
  frame: readonly FrameNode[],
  box: { readonly width: number; readonly height: number },
  measurer: TextMeasurer,
): Ink[] {
  const shown = checkTextBoxes(frame, box, measurer).texts;
  // The same frame with the short letters as `x`: a text of capitals, digits and short letters is
  // then one the checker holds by its glyphs, from the capital height to the baseline.
  const flat = checkTextBoxes(flatten(frame), box, measurer).texts;
  return shown.flatMap((text, index) => {
    if (text.id?.startsWith('chip') === true) return [];
    const glyphs = flat[index]!.glyphs;
    return [
      {
        id: text.id,
        text: text.text,
        x0: text.x0,
        x1: text.x1,
        y0: glyphs?.y0 ?? text.y0,
        y1: DESCENDING.test(text.text) || glyphs === undefined ? text.y1 : glyphs.y1,
      },
    ];
  });
}

function flatten(nodes: readonly FrameNode[]): FrameNode[] {
  return nodes.map((node) => {
    if (node.type === 'text') {
      return { ...node, text: node.text.replace(SHORT, 'x').replace(LOW_SIGNS, 'x') };
    }
    return node.type === 'group' ? { ...node, children: flatten(node.children) } : node;
  });
}

/** How far apart two boxes are: 0 when they touch or overlap, else the shortest way between them. */
function distance(
  a: { x0: number; y0: number; x1: number; y1: number },
  b: { x0: number; y0: number; x1: number; y1: number },
): number {
  const across = Math.max(0, a.x0 - b.x1, b.x0 - a.x1);
  const down = Math.max(0, a.y0 - b.y1, b.y0 - a.y1);
  return Math.hypot(across, down);
}

/**
 * That every chip shown in `nodes` (drawn in `BOX`) more than `faded` is `least` px or more from
 * every text's ink (with `least` 0: does not touch one) and clear of the mods. Returns how many
 * chips it looked at.
 */
export function expectClear(
  nodes: readonly FrameNode[],
  where: string,
  least = 2,
  faded = 0,
): number {
  const ink = inkOf(nodes, BOX, MEASURER);
  const mods = boxesOfIds(nodes, new Set(['mods-follow'])).map(([x0, y0, x1, y1]) => ({
    x0,
    y0,
    x1,
    y1,
  }));
  let checked = 0;
  for (const chip of shownChips(nodes).filter((shown) => shown.opacity > faded)) {
    for (const text of ink) {
      const apart = distance(chip, text);
      const what = `${where}: chip "${chip.text}" and "${text.text}"`;
      if (least > 0) expect(apart, what).toBeGreaterThanOrEqual(least);
      else expect(apart, what).toBeGreaterThan(0);
    }
    for (const box of mods)
      expect(distance(chip, box), `${where}: chip and mods`).toBeGreaterThan(0);
    // At the box's right edge, and no wider than 100 px.
    expect(chip.x1, where).toBeCloseTo(BOX.width, 5);
    expect(chip.x1 - chip.x0, where).toBeLessThanOrEqual(100);
    checked += 1;
  }
  return checked;
}
