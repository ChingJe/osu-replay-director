/**
 * The names and the values of the three standalone Showcase leaderboards (avatar, cards, compact):
 * a name wider than the room its row leaves it is shrunk, evenly and never cut, and so is a value
 * of ten digits; a row of ordinary data is drawn at full size. The places of the texts in both
 * lists (the first rows and the window that follows the play) and the cards' step are covered;
 * the text box checks (`look-text-boxes.test.ts`) cover that nothing runs into its neighbour.
 */
import { describe, expect, it } from 'vitest';
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
import { PESSIMISTIC_MEASURER } from '../../../test-support/pessimistic-measurer.ts';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import type { FrameNode, TextFrame } from '../src/style-packs/run/frame-types.ts';
import type { TextMeasurer } from '../src/style-packs/run/text-measure.ts';
import { colourOfHex } from '../src/style-packs/run/values.ts';
import type { Item, Value } from '../src/style-packs/run/values.ts';
import { DIRECTOR_THEME } from '../src/theme/theme.ts';
import { DIRECTOR } from './builtin-pack-fixtures.ts';
import { frameOf } from './style-pack-run-fixtures.ts';

const STYLES = ['avatar', 'card', 'compact'] as const;

const manifestOf = (style: string) =>
  BUILTIN_PACKS.find((entry) => entry.manifest.id === `builtin:leaderboard.${style}`)!.manifest;

/** A row: `name`, a `score` of the length asked for, the play's own row when `live`. */
function row(rank: number, name: string, score: number, live: boolean): Item {
  return {
    rank,
    'rank.text': String(rank),
    name,
    avatar: null,
    pp: 612.4 - rank,
    score,
    'score.total': score,
    accuracy: 0.9842,
    'combo.max': 1234,
    'count.miss': 0,
    mods: 'HDDT',
    grade: 'S',
    'grade.colour': colourOfHex('#f2c94c')!,
    'accuracy.text': '98.42',
    live,
  };
}

/** Six rows, the first of them the play's, and the last named `last` with a score of `score`. */
function board(last: string, score: number): Item[] {
  return [
    ...[1, 2, 3, 4, 5].map((rank) => row(rank, `Player ${rank}`, 6_412_830, rank === 1)),
    row(6, last, score, false),
  ];
}

/** The nodes `id` anywhere among `nodes`. */
function all(nodes: readonly FrameNode[], id: string): TextFrame[] {
  return nodes.flatMap((node) => [
    ...(node.id === id ? [node as TextFrame] : []),
    ...(node.type === 'group' ? all(node.children, id) : []),
  ]);
}

/** The frame of `style` showing `rows` in the order `order`, with `stagger` px between the cards. */
function drawn(
  style: string,
  rows: Item[],
  measurer: TextMeasurer,
  order: 'pp' | 'score',
  more: Record<string, Value> = {},
): FrameNode[] {
  const manifest = manifestOf(style);
  const params: Record<string, Value> = {
    rows: 6,
    order,
    highlight: colourOfHex('#8e9aff')!,
    avatar: true,
    stats: true,
    footer: true,
    stagger: 18,
    fill: colourOfHex('#232328')!,
    listMode: 'top',
    anchor: 'bottom',
    scrollTime: 300,
    ...more,
  };
  return frameOf(manifest, {
    values: { 'leaderboard.rows': rows, 'leaderboard.order': order },
    params,
    theme: DIRECTOR,
    measurer,
  });
}

/** The shrink of the name of the row `index` (the last one is the longest). */
const nameShrink = (frames: FrameNode[], index: number, id = 'name'): number =>
  all(frames, id)[index]!.shrink;

/** A sample of the fonts' widest letters. */
const WIDEST = 'WWWWWWWWWWWWWWW';

describe('the names and values of the Showcase leaderboards', () => {
  for (const style of STYLES) {
    it(`${style}: leave a row of ordinary data at full size`, () => {
      for (const order of ['pp', 'score'] as const) {
        // With the widths of the fonts the theme draws them in.
        const measurer = fontMeasurer(DIRECTOR_THEME.fonts);
        const frames = drawn(style, board('Alder', 6_100_000), measurer, order);
        for (const id of ['name', 'value']) {
          for (const one of all(frames, id)) expect(one.shrink, `${style} ${order} ${id}`).toBe(1);
        }
      }
    });

    it(`${style}: shrink a name of the widest letters, never cut, and a value of ten digits`, () => {
      const frames = drawn(style, board(WIDEST, 2_147_483_647), PESSIMISTIC_MEASURER, 'score');
      const names = all(frames, 'name');
      const last = names[names.length - 1]!;
      expect(last.text, style).toBe(WIDEST);
      // Shrunk, but not below the least a text may be shrunk to.
      // The compact rows have room for the name as it is; the others shrink it (to its floor at
      // the least, which the real fonts' wider capitals can reach).
      if (style !== 'compact') expect(last.shrink, style).toBeLessThan(1);
      expect(last.shrink, style).toBeGreaterThanOrEqual(0.4);
      const values = all(frames, 'value');
      const value = values[values.length - 1]!;
      expect(value.text, style).toBe('2,147,483,647');
      // A ten-digit score is drawn at about half its width, the wider measurer's a little less.
      expect(value.shrink, style).toBeLessThan(1);
      expect(value.shrink, style).toBeGreaterThanOrEqual(0.4);
    });

    it(`${style}: give the window that follows the play the same room`, () => {
      const rows = board(WIDEST, 2_147_483_647);
      const top = drawn(style, rows, PESSIMISTIC_MEASURER, 'score');
      const window = drawn(style, rows, PESSIMISTIC_MEASURER, 'score', { listMode: 'follow' });
      const shrunk = (frames: FrameNode[], id: string): number[] =>
        all(frames, id).map((one) => one.shrink);
      // The names of the fixed rows and of the window shrink the same when they stand in the
      // same place of a row.
      expect(Math.min(...shrunk(window, 'name-follow'))).toBeCloseTo(
        Math.min(...shrunk(top, 'name')),
        6,
      );
    });
  }

  it('card: have a card that steps in less room for its name', () => {
    const near = drawn('card', board(WIDEST, 6_100_000), PESSIMISTIC_MEASURER, 'pp', {
      stagger: 8,
    });
    const far = drawn('card', board(WIDEST, 6_100_000), PESSIMISTIC_MEASURER, 'pp', {
      stagger: 32,
    });
    // The last card is five places from the live one: it steps in by five times the stagger.
    expect(nameShrink(far, 5)).toBeLessThan(nameShrink(near, 5));
    expect(nameShrink(far, 5)).toBeGreaterThanOrEqual(0.4);
    // The live card does not step in, so its name does not depend on the stagger.
    expect(nameShrink(far, 0)).toBe(nameShrink(near, 0));
  });

  it('shows a name of 16 characters whole, and cuts a longer one with an ellipsis', () => {
    for (const style of STYLES) {
      const sixteen = 'abcdefghijklmnop';
      const frames = drawn(style, board(sixteen, 6_100_000), PESSIMISTIC_MEASURER, 'pp');
      expect(all(frames, 'name').at(-1)!.text, style).toBe(sixteen);
      const longer = drawn(style, board(`${sixteen}q`, 6_100_000), PESSIMISTIC_MEASURER, 'pp');
      expect(all(longer, 'name').at(-1)!.text, style).toBe('abcdefghijklmno…');
    }
  });
});
