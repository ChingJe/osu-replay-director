/**
 * How visible a chip of Arc's Rank chase is at the top of the window: it belongs to the row it
 * stands beside, so it is as faded as that row is while the list is scrolled (the row at the top
 * is dimmed) and while the row leaves at the top.
 */
import { describe, expect, it } from 'vitest';
import { START, TIME } from './set-pack-draw.ts';
import { chaseBoard, chipsOf, draw, upChip, windowRows } from './rank-chase-fixtures.ts';
import type { PackState } from './set-pack-states.ts';

const VALUES = Array.from({ length: 40 }, (_, index) => 900 - index * 8);

/** A window of 3 rows with the play second from the bottom: the row above it is the top one. */
function board(more: Partial<PackState> = {}): PackState {
  return chaseBoard('pp', VALUES.slice(0, 25), VALUES[24]! - 3, VALUES.slice(25), {
    places: [[START, 25]],
    ...more,
    params: { rows: 3, anchor: 'second', ...more.params },
  });
}

describe('the chips of the Arc rank chase at the top of the window', () => {
  it('are as dimmed as the row at the top while the list is scrolled', () => {
    const nodes = draw(board());
    const { rows, live } = windowRows(nodes);
    const above = rows.find((group) => Math.abs(group.y - (live.y - live.height)) < 1e-6)!;
    // The row at the top of a scrolled list is dimmed to 45 %.
    expect(above.opacity).toBeCloseTo(0.45, 5);
    expect(upChip(nodes)!.opacity).toBeCloseTo(above.opacity, 5);
  });

  it('are never more visible than the row they stand beside, while rows move and leave at the top', () => {
    let dimmed = 0;
    for (const [from, to] of [
      [25, 18],
      [18, 25],
    ] as const) {
      const at = board({
        places: [
          [START, from],
          [TIME, to],
        ],
      });
      for (let time = TIME - 20; time <= TIME + 700; time += 4) {
        const nodes = draw(at, time);
        const { rows, live } = windowRows(nodes);
        for (const chip of chipsOf(nodes).filter((shown) => shown.opacity > 0)) {
          // A chip stands halfway between the play's row and the row it belongs to.
          const rowTop = 2 * chip.y - live.y - live.height;
          const row = rows.find((group) => Math.abs(group.y - rowTop) < 1e-6)!;
          expect(chip.opacity, `${from} to ${to}, ${time} ms`).toBeLessThanOrEqual(
            row.opacity + 1e-6,
          );
          if (row.opacity < 0.99) dimmed += 1;
        }
      }
    }
    expect(dimmed).toBeGreaterThan(10);
  });
});
