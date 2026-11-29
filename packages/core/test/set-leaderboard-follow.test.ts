/**
 * The leaderboards of the four sets (Arc, Block, Hairline, Arcade) follow the play: the options
 * that say how, the fixed top rows of before when the list is asked to stay at the top, and the
 * window when it follows (where the rows stand, how the top of the list fades, the break below the
 * last score the website gave, the footer and the plates under the window, a rank of three digits).
 */
import { describe, expect, it } from 'vitest';
import { leaderboardSet } from '../src/style-packs/builtin/sets/leaderboard.ts';
import type { GroupFrame, RectFrame, TextFrame } from '../src/style-packs/run/frame-types.ts';
import type { FrameNode } from '../src/style-packs/run/frame-types.ts';
import type { TextMeasurer } from '../src/style-packs/run/text-measure.ts';
import { find, setDrawing, state } from './set-pack-draw.ts';
import { CHECKED_SETS, longBoard } from './set-pack-states.ts';
import type { PackState } from './set-pack-states.ts';
import { validateStylePack } from '../src/style-packs/validate.ts';

const START = Number.NEGATIVE_INFINITY;
/** The time of the standard states: the swaps of the places below are timed from it. */
const TIME = 10_000;

/** A leaderboard that follows: `count` scores, the play after `place`, `params` over the defaults. */
function following(
  count: number,
  place: number,
  more: Partial<PackState> = {},
  known = true,
): PackState {
  return state('normal', {
    values: { 'leaderboard.rows': longBoard(count, place, known) },
    places: [[START, place, known]],
    ...more,
    params: { listMode: 'follow', ...more.params },
  });
}

/** The groups of the rows of a window, from the top down: their slots (in rows of `height`) and opacities. */
function windowRows(nodes: readonly FrameNode[]): GroupFrame[] {
  return (find<GroupFrame>(nodes, 'rows-follow')?.children ?? []) as GroupFrame[];
}

const names = (rows: readonly GroupFrame[]): string[] =>
  rows.map((row) => (find<TextFrame>(row.children, 'name-follow')?.text ?? '').toLowerCase());

describe.each(CHECKED_SETS.map(({ tokens }) => [tokens.id, tokens] as const))(
  'the leaderboard of the %s set',
  (_, tokens) => {
    const { draw } = setDrawing(tokens);
    const { row: rowTokens, footer } = tokens.leaderboard;
    const rowHeight = rowTokens.height;

    it('has the three options, the list following the play by default', () => {
      const manifest = leaderboardSet(tokens);
      const params = manifest.params!.filter((param) =>
        ['listMode', 'anchor', 'scrollTime'].includes(param.key),
      );
      expect(params).toMatchObject([
        { key: 'listMode', label: 'List', default: 'follow' },
        {
          key: 'anchor',
          label: 'Player position',
          default: 'bottom',
          choices: [{ value: 'bottom' }, { value: 'second' }, { value: 'middle' }],
          enabledIf: "var(--listMode) == 'follow'",
        },
        {
          key: 'scrollTime',
          label: 'Scroll time',
          default: 300,
          min: 0,
          max: 1000,
          step: 50,
          unit: 'ms',
          enabledIf: "var(--listMode) == 'follow'",
        },
      ]);
      // The pack is of a format that has `follow` and the total score, and it is a sound pack.
      expect(manifest.formatVersion).toBeGreaterThanOrEqual(2);
      expect(
        validateStylePack(JSON.parse(JSON.stringify(manifest)), ['style.json'], {
          allowBuiltin: true,
        }),
      ).toMatchObject({ ok: true });
    });

    it('draws the first rows as it did, and no window, when the list is asked to stay at the top', () => {
      const nodes = draw('leaderboard', state('normal', { params: { listMode: 'top' } }));
      expect(find(nodes, 'rows')).toBeDefined();
      expect(find(nodes, 'window')).toBeUndefined();
    });

    it('draws the window, and not the first rows, when it follows the play', () => {
      const nodes = draw('leaderboard', following(40, 25));
      expect(find(nodes, 'window')).toBeDefined();
      expect(find(nodes, 'rows')).toBeUndefined();
      expect(find(nodes, 'rank-follow')).toBeDefined();
    });

    it('stands the play’s row on the last row, the rows above it scrolled off, and draws it last', () => {
      const nodes = draw('leaderboard', following(40, 25));
      const window = find<GroupFrame>(nodes, 'window')!;
      expect(window.clip).toBe(true);
      expect(window.height).toBeCloseTo(8 * rowHeight, 5);
      const rows = windowRows(nodes);
      expect(rows).toHaveLength(8);
      expect(names(rows)).toEqual([
        'rival 19',
        'rival 20',
        'rival 21',
        'rival 22',
        'rival 23',
        'rival 24',
        'rival 25',
        'player',
      ]);
      expect(rows.map((row) => row.y)).toEqual(rows.map((_, index) => index * rowHeight));
      expect(find<TextFrame>(rows.at(-1)!.children, 'rank-follow')!.text).toBe('26');
    });

    it('dims the row at the top while the list is scrolled, and the play’s row never', () => {
      const rows = windowRows(draw('leaderboard', following(40, 25)));
      // 100 - 55 % at the top row; the rows below it and the play’s row as they are.
      expect(rows[0]!.opacity).toBeCloseTo(0.45, 5);
      expect(rows.slice(1).map((row) => row.opacity)).toEqual(rows.slice(1).map(() => 1));
      // At the top of the list nothing is above the window, so nothing is dimmed.
      const top = windowRows(draw('leaderboard', following(40, 3)));
      expect(top.every((row) => row.opacity === 1)).toBe(true);
    });

    it('moves the rows part of the way while the play passes a score, and fades the one leaving', () => {
      // The play climbs from 26 scores above it to 25 and is half way there.
      const swap = following(40, 25, {
        time: TIME,
        places: [
          [START, 26],
          [TIME - 150, 25],
        ],
      });
      const rows = windowRows(draw('leaderboard', swap));
      const ys = rows.map((row) => row.y);
      // The list is scrolled by 18.5 rows: its rows stand half a row off the grid.
      expect(ys[0]).toBeCloseTo(-0.5 * rowHeight, 5);
      expect(ys[1]).toBeCloseTo(0.5 * rowHeight, 5);
      // The row leaving at the top is half in view and half as visible as the rows below,
      // which are dimmed by the top as they are at rest.
      expect(rows[0]!.opacity).toBeCloseTo(0.5 * (1 - 0.55), 5);
      expect(rows[1]!.opacity).toBeCloseTo(1 - 0.55 * 0.5, 5);
      expect(rows.at(-1)!.y).toBeCloseTo(7 * rowHeight, 5);
    });

    it('shows three dots between the last score and a play whose place is not known', () => {
      const nodes = draw('leaderboard', following(100, 100, {}, false));
      const dots = find<GroupFrame>(nodes, 'break')!;
      const [first, second, third] = dots.children;
      expect(dots.children).toHaveLength(3);
      // One above the other, a step apart, about the middle of the break’s row.
      expect(second!.y - first!.y).toBeCloseTo(8, 5);
      expect(third!.y - second!.y).toBeCloseTo(8, 5);
      expect(first!.x).toBe(second!.x);
      expect(dots.opacity).toBeCloseTo(0.75, 5);
      // The break is the row above the play’s; the play has no rank.
      const rows = windowRows(nodes);
      const live = rows.at(-1)!;
      expect(find<TextFrame>(live.children, 'rank-follow')!.text).toBe('—');
      expect(dots.y).toBeCloseTo(live.y - rowHeight, 5);
      // No break while the place is known.
      expect(find(draw('leaderboard', following(100, 50)), 'break')).toBeUndefined();
    });

    it('has the footer under the window, whatever height it has', () => {
      const footerOf = (at: PackState): TextFrame =>
        find<TextFrame>(draw('leaderboard', at), 'footer')!;
      expect(footerOf(following(40, 25)).y).toBeCloseTo(8 * rowHeight + footer / 2, 5);
      // Fewer scores than rows: the window is as high as the list (the scores and the play’s row).
      expect(footerOf(following(3, 3)).y).toBeCloseTo(4 * rowHeight + footer / 2, 5);
      // The break takes a row too: the list is a row higher than the rows `take` gives it.
      expect(footerOf(following(5, 5, {}, false)).y).toBeCloseTo(7 * rowHeight + footer / 2, 5);
      // The first rows of before are as they were.
      const top = state('normal', { params: { listMode: 'top', rows: 6 } });
      expect(footerOf(top).y).toBeCloseTo(6 * rowHeight + footer / 2, 5);
    });

    it('puts what is under the rows, where the set has a plate, under the window too', () => {
      const plate = find<RectFrame>(draw('leaderboard', following(3, 3)), 'footer-block');
      if (plate !== undefined) expect(plate.y).toBeCloseTo(4 * rowHeight, 5);
    });

    it('squeezes a rank of three digits into the room of the rank, and leaves one of two digits', () => {
      const { size, maxWidth } = tokens.leaderboard.shape.rank;
      // A measurer in which two digits of the rank’s size fit its room and three do not.
      const glyph = (maxWidth * 5) / 12 / size;
      const measurer: TextMeasurer = {
        measure: (run) => {
          const width = [...run.text].length * (run.size === size ? glyph * size : run.size * 0.5);
          return {
            width,
            ascent: run.size * 0.8,
            descent: run.size * 0.2,
            lines: [width],
            lineHeight: run.size,
          };
        },
      };
      const rankOf = (count: number, place: number, rows: number): TextFrame => {
        const nodes = draw('leaderboard', following(count, place, { measurer, params: { rows } }));
        return find<TextFrame>(windowRows(nodes).at(-1)!.children, 'rank-follow')!;
      };
      const three = rankOf(100, 100, 12);
      expect(three.text).toBe('101');
      expect(three.textWidth).toBeCloseTo(maxWidth, 5);
      const two = rankOf(40, 25, 8);
      expect(two.text).toBe('26');
      expect(two.textWidth).toBeLessThan(maxWidth);
      expect(two.textWidth).toBeCloseTo(2 * glyph * size, 5);
    });

    it('does not work out a window for the rows of the top', () => {
      let asked = 0;
      const places = (): null => {
        asked++;
        return null;
      };
      draw('leaderboard', state('normal', { params: { listMode: 'top' }, places }));
      expect(asked).toBe(0);
      // It does for the window.
      draw('leaderboard', following(40, 25, { places }));
      expect(asked).toBeGreaterThan(0);
    });
  },
);
