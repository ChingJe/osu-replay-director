/**
 * The chips of Arc's Rank chase at 8 to 12 rows: above 8 rows the rows shrink to fit the box, and
 * the chips shrink with them, but their text is never drawn under 11 px high. Where the rows no
 * longer leave room for a chip that size and 2 px of clear space either side, the chips are not
 * drawn. Checked with the real fonts in the box of the built-in layout preset, on a board that
 * has not scrolled, on one that has (the chip under the window too), and on one whose play is
 * last, and while the list scrolls and the play passes rows.
 */
import { describe, expect, it } from 'vitest';
import { START, TIME } from './set-pack-draw.ts';
import { chaseBoard, chipsOf, draw, expectClear, real, shownChips } from './rank-chase-fixtures.ts';

/** The smallest text of Arc's HUD, px of the 1920 by 1080 frame. */
const SMALLEST = 11;

/** The most rows at which the chips are drawn: the rows leave room for them up to there. */
const MOST_ROWS_WITH_CHIPS = 9;

const VALUES = Array.from({ length: 40 }, (_, index) => 900 - index * 8);

/** A board of 40 scores with the play after `place` of them, drawn at `rows` rows. */
function board(place: number, rows: number, more: Parameters<typeof chaseBoard>[4] = {}) {
  return real(
    chaseBoard('pp', VALUES.slice(0, place), VALUES[place - 1]! - 3, VALUES.slice(place), {
      places: [[START, place]],
      ...more,
      params: { rows, ...more.params },
    }),
  );
}

/** How many chips each sample board shows: above and below, above and under the window, above. */
const SAMPLES = [
  { name: 'not scrolled', place: 3, chips: 2 },
  { name: 'scrolled', place: 25, chips: 2 },
  { name: 'play last', place: 40, chips: 1 },
] as const;

describe('the chips of the Arc rank chase at 8 to 12 rows', () => {
  for (const rows of [8, 9, 10, 11, 12]) {
    for (const { name, place, chips } of SAMPLES) {
      const shown = rows <= MOST_ROWS_WITH_CHIPS ? chips : 0;
      it(`${shown === 0 ? 'hide' : 'draw'} ${shown} chip(s) clear of every text, text of ${SMALLEST} px or more, at ${rows} rows, ${name}`, () => {
        const nodes = draw(board(place, rows));
        expect(shownChips(nodes)).toHaveLength(shown);
        expect(expectClear(nodes, `${rows} rows, ${name}`)).toBe(shown);
        for (const chip of shownChips(nodes)) {
          expect(chip.textHeight, `${rows} rows, ${name}`).toBeGreaterThanOrEqual(SMALLEST - 1e-6);
          // Never larger than at 8 rows, 12 px high.
          expect(chip.y1 - chip.y0, `${rows} rows, ${name}`).toBeLessThanOrEqual(12 + 1e-6);
          expect(chip.textHeight, `${rows} rows, ${name}`).toBeLessThanOrEqual(12 + 1e-6);
        }
      });
    }
  }

  it('shrinks the plate with the rows while the text stays at its least size', () => {
    const at = (rows: number) => shownChips(draw(board(3, rows)))[0]!;
    expect(at(8).y1 - at(8).y0).toBeCloseTo(12, 5);
    expect(at(8).textHeight).toBeCloseTo(12, 5);
    expect(at(9).y1 - at(9).y0).toBeLessThan(12);
    expect(at(9).y1 - at(9).y0).toBeGreaterThanOrEqual(9.6 - 1e-6);
    expect(at(9).textHeight).toBeCloseTo(SMALLEST, 5);
  });

  it('keeps clear of every text while the list scrolls and the play passes rows, at 9 rows', () => {
    let checked = 0;
    for (const [from, to] of [
      [30, 22],
      [22, 30],
      [26, 25],
      [25, 26],
    ] as const) {
      const at = board(22, 9, {
        places: [
          [START, from],
          [TIME, to],
        ],
      });
      for (let time = TIME - 20; time <= TIME + 700; time += 8) {
        const nodes = draw(at, time);
        // A chip fading in or out over the last twentieth of a row may come closer.
        checked += expectClear(nodes, `${from} to ${to}, ${time} ms`, 2, 0.99);
        expectClear(nodes, `${from} to ${to}, ${time} ms, touching`, 0);
      }
    }
    expect(checked).toBeGreaterThan(20);
  });

  it('draws no chip at 12 rows while the list scrolls and the play passes rows', () => {
    for (const [from, to] of [
      [30, 22],
      [26, 25],
      [25, 26],
    ] as const) {
      const at = board(22, 12, {
        places: [
          [START, from],
          [TIME, to],
        ],
      });
      for (let time = TIME - 20; time <= TIME + 700; time += 8) {
        expect(
          chipsOf(draw(at, time)).filter((chip) => chip.opacity > 0),
          `${from} to ${to}, ${time} ms`,
        ).toEqual([]);
      }
    }
  });
});
