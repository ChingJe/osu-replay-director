import { expect, it } from 'vitest';
import { overlap, placeCard, placeNote } from '../src/tutorial/placing.ts';
import type { Around, Box } from '../src/tutorial/placing.ts';

const CARD = { w: 296, h: 100 };
const around = (more: Partial<Around>): Around => ({
  window: { w: 1000, h: 800 },
  targets: [],
  keep: [],
  words: [],
  controls: [],
  ...more,
});
const inside = (box: Box): boolean =>
  box.x >= 0 && box.y >= 0 && box.x + box.w <= 1000 && box.y + box.h <= 800;

it('goes beside the target, in the window and off the target, wherever that is', () => {
  for (const x of [0, 300, 600, 960]) {
    for (const y of [0, 200, 500, 770]) {
      const target = { x, y, w: 40, h: 30 };
      const placed = placeCard(CARD, around({ targets: [target] }));
      const box = { ...placed, ...CARD };
      expect(inside(box), `${x},${y}`).toBe(true);
      expect(overlap(box, target), `${x},${y}`).toBe(0);
      expect(placed.side).not.toBe('corner');
    }
  }
});

it('leaves the picture free, going to a corner when it has to', () => {
  const picture = { x: 220, y: 60, w: 780, h: 740 };
  const target = { x: 400, y: 20, w: 80, h: 30 };
  const placed = placeCard(
    { w: 200, h: 100 },
    around({ targets: [target], keep: [picture, { x: 0, y: 0, w: 1000, h: 19 }] }),
  );
  expect(overlap({ ...placed, w: 200, h: 100 }, picture)).toBe(0);
});

it('takes the side that covers the fewest controls', () => {
  const target = { x: 480, y: 400, w: 40, h: 30 };
  const right = { x: 532, y: 300, w: 468, h: 260 };
  expect(placeCard(CARD, around({ targets: [target] })).side).toBe('right');
  expect(placeCard(CARD, around({ targets: [target], controls: [right] })).side).toBe('left');
});

it('keeps to the side asked for, whatever that covers', () => {
  const target = { x: 480, y: 400, w: 40, h: 30 };
  const below = { x: 300, y: 435, w: 400, h: 200 };
  const asked = around({ targets: [target], controls: [below] });
  expect(placeCard(CARD, asked).side).not.toBe('below');
  expect(placeCard(CARD, asked, 'below').side).toBe('below');
});

it('goes to the top right when asked for the corner', () => {
  const target = { x: 300, y: 20, w: 40, h: 30 };
  const { x, y } = placeCard(CARD, around({ targets: [target] }), 'corner');
  expect({ x, y }).toEqual({ x: 1000 - 296 - 12, y: 84 });
});

it('puts a note on a side of its target, off everything pointed at', () => {
  const target = { x: 480, y: 400, w: 40, h: 30 };
  const other = { x: 380, y: 330, w: 240, h: 60 };
  const size = { w: 150, h: 24 };
  const box = { ...placeNote(size, target, around({ targets: [other] })), ...size };
  expect(overlap(box, target) + overlap(box, other)).toBe(0);
});
