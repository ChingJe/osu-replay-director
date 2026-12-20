/**
 * The chip under the play's row of Arc's Rank chase: while the list follows the play to the last
 * slot of the window, the row below it is outside the window and carries no chip of its own, so
 * the chip that says how far ahead of the next entry the play is stands under the window. Checked
 * with the real fonts in the box of the built-in layout preset: that it is drawn on boards of 50
 * and 100 scores, says the right entry's gap, stays clear of every text (the board's footer
 * included), and is not drawn where the row below is in the window, where there is no entry
 * below, or while the play passes a row.
 */
import { describe, expect, it } from 'vitest';
import { START, TIME } from './set-pack-draw.ts';
import {
  BOX,
  chaseBoard,
  chipsOf,
  downChip,
  draw,
  expectClear,
  inkOf,
  real,
  shownChips,
  upChip,
  windowRows,
} from './rank-chase-fixtures.ts';
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
import { ARC_THEME } from '../src/theme/theme.ts';

const MEASURER = fontMeasurer(ARC_THEME.fonts);

/** The scores of the other players, best first, in pp: 8 apart, so every gap is told by its place. */
const others = (count: number): number[] =>
  Array.from({ length: count }, (_, index) => 900 - index * 8);

/** A gap in pp as a chip writes it. */
const pp = (gap: number): string =>
  `${gap < 9.95 ? gap.toFixed(1) : Math.round(gap).toLocaleString('en-US')} pp`;

/**
 * A board of `entries` scores with the play after `place` of them, 3 pp behind the one above and
 * 5 pp ahead of the one below, drawn in the preset's box.
 */
function board(entries: number, place: number, params: Record<string, string | number> = {}) {
  const rivals = others(entries - 1);
  const you = rivals[place - 1]! - 3;
  return {
    rivals,
    you,
    at: real(
      chaseBoard('pp', rivals.slice(0, place), you, rivals.slice(place), {
        places: [[START, place]],
        params,
      }),
    ),
  };
}

describe('the chip of the Arc rank chase under the window', () => {
  for (const entries of [50, 100]) {
    it(`is drawn under the play's row on a board of ${entries} scores, clear of every text`, () => {
      const { rivals, you, at } = board(entries, 30);
      const nodes = draw(at);
      const up = upChip(nodes)!;
      const down = downChip(nodes)!;
      expect(up.text).toBe(pp(rivals[29]! - you));
      expect(down.text).toBe(pp(you - rivals[30]!));
      expect(down.underWindow).toBe(true);
      expect(up.underWindow).toBe(false);
      // A row apart: one at the play's upper edge, the other at its lower.
      const row = windowRows(nodes).live.height * (BOX.height / 400);
      expect((down.y0 + down.y1) / 2 - (up.y0 + up.y1) / 2).toBeCloseTo(row, 0);
      // The footer is among the texts the chip is held clear of.
      expect(inkOf(nodes, BOX, MEASURER).some((text) => text.text === 'Sorted by pp')).toBe(true);
      expect(expectClear(nodes, `${entries} scores`)).toBe(2);
    });
  }

  it('says the gap in score on a board ranked by score, clear of the footer', () => {
    const rivals = others(49).map((value) => value * 5000);
    const you = rivals[28]! - 15_000;
    const at = real(
      chaseBoard('score', rivals.slice(0, 29), you, rivals.slice(29), {
        places: [[START, 29]],
      }),
    );
    const nodes = draw(at);
    expect(upChip(nodes)!.text).toBe((rivals[28]! - you).toLocaleString('en-US'));
    expect(downChip(nodes)!.text).toBe((you - rivals[29]!).toLocaleString('en-US'));
    expect(downChip(nodes)!.underWindow).toBe(true);
    expect(inkOf(nodes, BOX, MEASURER).some((text) => text.text === 'Sorted by score')).toBe(true);
    expect(expectClear(nodes, 'score board')).toBe(2);
  });

  it('is not drawn where the play is last on the board, but the chip above is', () => {
    for (const entries of [50, 100]) {
      const rivals = others(entries - 1);
      const you = rivals.at(-1)! - 3;
      const nodes = draw(
        real(
          chaseBoard('pp', rivals, you, [], {
            places: [[START, entries - 1]],
          }),
        ),
      );
      expect(upChip(nodes)!.text, `${entries} scores`).toBe(pp(3));
      expect(downChip(nodes), `${entries} scores`).toBeUndefined();
      expect(shownChips(nodes)).toHaveLength(1);
    }
  });

  it('is not drawn where the row below is in the window, which has the chip itself', () => {
    for (const anchor of ['second', 'middle']) {
      const { at } = board(50, 30, { anchor });
      const nodes = draw(at);
      expect(
        shownChips(nodes).map((chip) => [chip.up, chip.underWindow]),
        anchor,
      ).toEqual([
        [true, false],
        [false, false],
      ]);
    }
    // Before the list scrolls, at the 4th place, the rows below are in the window.
    const { at } = board(50, 3);
    expect(shownChips(draw(at)).map((chip) => chip.underWindow)).toEqual([false, false]);
  });

  it('is not drawn without the option, or on a board of the first rows', () => {
    expect(shownChips(draw(board(50, 30, { chips: 0 }).at))).toEqual([]);
    const fixed = board(50, 30, { listMode: 'top' }).at;
    expect(chipsOf(draw(fixed))).toEqual([]);
  });

  it('says the gap to the entry below the place the play shows, before and after it passes a row', () => {
    // The play's real row stays at 29 rows from the top; it is shown at the 31st place until
    // `TIME`, and then at the 30th: the entry below is the next one each time.
    const rivals = others(49);
    const you = rivals[28]! - 3;
    for (const [from, to] of [
      [30, 29],
      [29, 30],
    ] as const) {
      const at = real(
        chaseBoard('pp', rivals.slice(0, 29), you, rivals.slice(29), {
          places: [
            [START, from],
            [TIME, to],
          ],
        }),
      );
      for (const [time, place] of [
        [TIME - 100, from],
        [TIME + 3000, to],
      ] as const) {
        const nodes = draw(at, time);
        const below = shownChips(nodes).find((chip) => chip.underWindow)!;
        expect(below.text, `${time - TIME} ms`).toBe(pp(Math.max(0, you - rivals[place]!)));
        expectClear(nodes, `${time - TIME} ms`);
      }
    }
  });

  it('is not drawn while a row passes the play’s, up and down, and stays clear of the texts', () => {
    const rivals = others(49);
    const you = rivals[28]! - 3;
    let steady = 0;
    let moving = 0;
    for (const [from, to] of [
      [30, 29],
      [29, 30],
    ] as const) {
      const at = real(
        chaseBoard('pp', rivals.slice(0, 29), you, rivals.slice(29), {
          places: [
            [START, from],
            [TIME, to],
          ],
        }),
      );
      for (let time = TIME - 20; time <= TIME + 500; time += 2) {
        const nodes = draw(at, time);
        const { rows, live } = windowRows(nodes);
        const passing = rows.some(
          (group) => group !== live && Math.abs(group.y - live.y) < 0.94 * live.height,
        );
        const under = chipsOf(nodes).filter((chip) => chip.underWindow);
        if (passing) {
          moving += 1;
          for (const chip of under) expect(chip.opacity, `${from} to ${to}, ${time} ms`).toBe(0);
        } else if (under.some((chip) => chip.opacity > 0.99)) steady += 1;
        expectClear(nodes, `${from} to ${to}, ${time} ms`, 0);
      }
    }
    expect(moving).toBeGreaterThan(20);
    expect(steady).toBeGreaterThan(20);
  });
});
