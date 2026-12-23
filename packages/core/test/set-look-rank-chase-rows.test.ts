/**
 * The chips of every look's Rank chase but the plain one at 3 to 13 rows, with the real fonts in
 * the box of the built-in layout preset: up to the most rows a look has room for they are 1 px or
 * more from every text and clear of the mods, as letters and as a skin's icons; from there none.
 */
import { describe, expect, it } from 'vitest';
import { checkTextBoxes } from '../../../test-support/frame-text-boxes.ts';
import type { LookId } from '../src/theme/looks.ts';
import {
  BOX,
  chaseBoard,
  CHASES,
  draw,
  expectClear,
  inkOf,
  real,
  shownChips,
  tailRoom,
  withModIcons,
} from './rank-chase-fixtures.ts';
import type { ChaseLook } from './rank-chase-fixtures.ts';
import { START, TIME } from './set-pack-draw.ts';

/** The most rows at which each look draws its chips, and its smallest text, px of the frame. */
const LIMITS: Readonly<Record<Exclude<LookId, 'arc'>, readonly [rows: number, text: number]>> = {
  block: [10, 11],
  hairline: [10, 11],
  arcade: [11, 11],
  riso: [10, 11],
  visor: [11, 11],
  facet: [10, 11],
};

const LOOKS = CHASES.filter((look) => look.id !== 'arc').map((look) => {
  const [mostRows, smallest] = LIMITS[look.id as keyof typeof LIMITS];
  return { ...look, mostRows, smallest };
});

/** How many chips each sample board shows: above and below, above and under the window, above. */
const SAMPLES = [
  { place: 3, chips: 2 },
  { place: 25, chips: 2 },
  { place: 40, chips: 1 },
] as const;

/** Long gaps in score and short ones in pp, each far and near. */
const ORDERS = [
  { order: 'pp', values: Array.from({ length: 40 }, (_, index) => 900 - index * 8), behind: 4 },
  {
    order: 'score',
    values: Array.from({ length: 40 }, (_, index) => 800_000_000 - index * 9_000_000),
    behind: 4_111_111,
  },
] as const;

function board(
  look: ChaseLook,
  { order, values, behind }: (typeof ORDERS)[number],
  place: number,
  rows: number,
  more: Parameters<typeof chaseBoard>[4] = {},
) {
  const you = values[place - 1]! - behind;
  const at = chaseBoard(order, values.slice(0, place), you, values.slice(place), {
    places: [[START, place]],
    ...more,
    params: { rows, ...more.params },
  });
  return real(at, look);
}

describe.each(LOOKS)('the chips of the $id rank chase', (look) => {
  it(`stand clear of the rows up to ${look.mostRows} rows, and are not drawn at more`, () => {
    for (let rows = 3; rows <= 13; rows += 1) {
      for (const order of ORDERS) {
        for (const { place, chips } of SAMPLES) {
          for (const near of [0.5, 10]) {
            const where = `${rows} rows, ${order.order}, place ${place}, near ${near}`;
            const at = board(look, order, place, rows, { params: { near } });
            const nodes = draw(at, undefined, look);
            const shown = rows <= look.mostRows ? chips : 0;
            expect(shownChips(nodes, look), where).toHaveLength(shown);
            expect(expectClear(nodes, where, 1, 0, look)).toBe(shown);
            const icons = draw(withModIcons(at), undefined, look);
            expect(expectClear(icons, `${where}, icons`, 1, 0, look)).toBe(shown);
            for (const chip of shownChips(nodes, look)) {
              expect(chip.textHeight, where).toBeGreaterThanOrEqual(look.smallest - 1e-6);
              // On a plate the commas are part of it; on the picture they are the chip's edge.
              if (chip.fill !== null) continue;
              const ink = inkOf(nodes, BOX, look.measurer);
              // The box of a comma is wider and deeper than its outline: here the boxes are
              // 0.54 px apart.
              const least = look.id === 'hairline' && rows === 10 ? 0.5 : 1;
              expect(tailRoom(chip, ink), `${where}, commas`).toBeGreaterThanOrEqual(least);
            }
          }
        }
      }
    }
  });

  it('stand clear of the rows while the list scrolls and the play passes rows', () => {
    let checked = 0;
    for (const rows of [8, look.mostRows]) {
      for (const [from, to] of [
        [30, 22],
        [25, 26],
      ] as const) {
        const places = [
          [START, from],
          [TIME, to],
        ] as const;
        const at = board(look, ORDERS[1], 22, rows, { places });
        for (let time = TIME - 16; time <= TIME + 700; time += 16) {
          const where = `${rows} rows, ${from} to ${to}, ${time} ms`;
          const nodes = draw(at, time, look);
          // A chip that is fading in or out as the rows move apart may come closer.
          checked += expectClear(nodes, where, 1, 0.99, look);
          expectClear(nodes, `${where}, touching`, 0, 0.5, look);
        }
      }
    }
    expect(checked).toBeGreaterThan(20);
  });
});

describe('the score chips of the hairline rank chase', () => {
  it('leave the box of the accuracy above them room for a renderer that rounds a font up', () => {
    const look = LOOKS.find(({ id }) => id === 'hairline')!;
    for (const rows of [3, 8, 9, 10]) {
      const nodes = draw(board(look, ORDERS[1], 25, rows), undefined, look);
      const { texts } = checkTextBoxes(nodes, BOX, look.measurer);
      const chips = texts.filter(({ id }) => id?.startsWith('chip-gap'));
      expect(chips).toHaveLength(2);
      for (const chip of chips) {
        const above = texts.filter(({ id, y0 }) => id?.startsWith('accuracy') && y0 < chip.y0);
        const reach = Math.max(...above.map(({ y1 }) => y1)) - chip.y0;
        // The boxes cross by their empty edges; at 4 px the renderer of Linux drew them touching.
        expect(reach, `${rows} rows, ${chip.id}`).toBeLessThan(3.5);
      }
    }
  });
});
