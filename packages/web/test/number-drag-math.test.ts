import { describe, expect, it } from 'vitest';
import {
  DRAG_THRESHOLD,
  LOCK_SKIPPED_MOVES,
  MAX_JUMP,
  NumberDrag,
  dragMultiplier,
} from '../src/ui/number-drag-math.ts';

const NO_KEYS = { shift: false, alt: false, ctrl: false };

/** A move to `clientX` that went `movementX` from the last event. */
function at(clientX: number, movementX: number, keys: Partial<typeof NO_KEYS> = {}) {
  return { clientX, movementX, ...NO_KEYS, ...keys };
}

describe('dragMultiplier', () => {
  it('is 1, 10 with Shift, a tenth with Alt or Ctrl, and 1 for both', () => {
    expect(dragMultiplier(NO_KEYS)).toBe(1);
    expect(dragMultiplier({ ...NO_KEYS, shift: true })).toBe(10);
    expect(dragMultiplier({ ...NO_KEYS, alt: true })).toBeCloseTo(0.1);
    expect(dragMultiplier({ ...NO_KEYS, ctrl: true })).toBeCloseTo(0.1);
    expect(dragMultiplier({ shift: true, alt: true, ctrl: false })).toBeCloseTo(1);
  });
});

describe('NumberDrag', () => {
  it('is no drag for a press that moves less than the threshold', () => {
    const drag = new NumberDrag({ start: 50, perPixel: 1, clientX: 100 });
    expect(drag.move(at(102, 2))).toBeNull();
    expect(drag.move(at(98, -4))).toBeNull();
    expect(drag.dragging).toBe(false);
  });

  it('starts counting where the threshold was crossed, so the value does not jump', () => {
    const drag = new NumberDrag({ start: 50, perPixel: 1, clientX: 100 });
    // The first event past the threshold only begins the drag: the value is still the start.
    expect(drag.move(at(100 + DRAG_THRESHOLD, DRAG_THRESHOLD))).toBe(50);
    expect(drag.dragging).toBe(true);
    expect(drag.move(at(106, 3))).toBe(53);
    expect(drag.move(at(104, -2))).toBe(51);
  });

  it('counts the pointer both ways and keeps the value within the limits', () => {
    const drag = new NumberDrag({ start: 5, perPixel: 2, min: 0, max: 10, clientX: 0 });
    drag.move(at(10, 10));
    expect(drag.move(at(12, 2))).toBe(9);
    expect(drag.move(at(20, 8))).toBe(10);
    // Coming back goes at once: the pointer's excess past the limit was not kept.
    expect(drag.move(at(19, -1))).toBe(8);
  });

  it('scales a pixel by the keys held at each event', () => {
    const drag = new NumberDrag({ start: 0, perPixel: 1, clientX: 0 });
    drag.move(at(5, 5));
    expect(drag.move(at(6, 1, { shift: true }))).toBe(10);
    expect(drag.move(at(7, 1, { alt: true }))).toBeCloseTo(10.1);
    expect(drag.move(at(8, 1, { ctrl: true }))).toBeCloseTo(10.2);
  });

  it('ignores the false jump of the first moves after the pointer is locked', () => {
    const drag = new NumberDrag({ start: 0, perPixel: 1, clientX: 0 });
    drag.move(at(4, 4));
    drag.move(at(6, 2));
    drag.lock();
    // Chromium reports a move from the pointer's old place to the middle of the screen.
    for (let index = 0; index < LOCK_SKIPPED_MOVES; index++) {
      expect(drag.move(at(6, 700))).toBeNull();
    }
    expect(drag.move(at(6, 3))).toBe(5);
    expect(drag.move(at(6, -1))).toBe(4);
  });

  it('drops a single move larger than the glitch limit', () => {
    const drag = new NumberDrag({ start: 0, perPixel: 1, clientX: 0 });
    drag.move(at(5, 5));
    expect(drag.move(at(5 + MAX_JUMP + 1, MAX_JUMP + 1))).toBeNull();
    expect(drag.move(at(5 + MAX_JUMP + 2, 1))).toBe(1);
    drag.lock();
    drag.move(at(0, 0));
    drag.move(at(0, 0));
    expect(drag.move(at(0, MAX_JUMP + 1))).toBeNull();
    expect(drag.move(at(0, MAX_JUMP))).toBe(1 + MAX_JUMP);
  });

  it('goes on from the pointer where it is when the lock ends', () => {
    const drag = new NumberDrag({ start: 0, perPixel: 1, clientX: 0 });
    drag.move(at(5, 5));
    drag.lock();
    drag.unlock();
    // The first event only takes the place; the next ones are differences of clientX again.
    expect(drag.move(at(300, 0))).toBeNull();
    expect(drag.move(at(302, 2))).toBe(2);
  });

  it('never changes the value by more than the pixels the pointer moved', () => {
    const drag = new NumberDrag({ start: 0, perPixel: 0.5, clientX: 0 });
    let last = 0;
    let x = 0;
    for (const step of [1, 1, 2, 3, 5, 8, 13, 21]) {
      x += step;
      const value = drag.move(at(x, step));
      if (value === null) continue;
      expect(Math.abs(value - last)).toBeLessThanOrEqual(step * 0.5 + 1e-9);
      last = value;
    }
    expect(drag.dragging).toBe(true);
  });
});

describe('NumberDrag with a step of its own for Shift and Ctrl', () => {
  // A time in ms: a pixel is a frame (20 ms), with Shift a second, with Ctrl a minute.
  const drag = (): NumberDrag => {
    const started = new NumberDrag({
      start: 0,
      perPixel: 20,
      stepWith: { shift: 1000, ctrl: 60_000 },
      clientX: 100,
    });
    started.move(at(100 + DRAG_THRESHOLD, DRAG_THRESHOLD));
    return started;
  };

  it('moves by a frame, a second or a minute a pixel', () => {
    const base = DRAG_THRESHOLD + 100;
    expect(drag().move(at(base + 1, 1))).toBe(20);
    expect(drag().move(at(base + 1, 1, { shift: true }))).toBe(1000);
    expect(drag().move(at(base + 2, 2, { ctrl: true }))).toBe(120_000);
    // Ctrl wins over Shift, and a move back goes back by the same step.
    expect(drag().move(at(base + 1, 1, { ctrl: true, shift: true }))).toBe(60_000);
    expect(drag().move(at(base - 1, -1, { shift: true }))).toBe(-1000);
  });

  it('keeps the usual tenfold and tenth without a step of its own', () => {
    const plain = new NumberDrag({ start: 0, perPixel: 20, clientX: 100 });
    plain.move(at(100 + DRAG_THRESHOLD, DRAG_THRESHOLD));
    expect(plain.move(at(104, 1, { shift: true }))).toBe(200);
  });
});
