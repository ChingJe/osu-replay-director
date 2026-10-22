/**
 * The updates a client makes between recorded frames (`framesWithUpdates`):
 * none for stable, lazer's display updates with the cursor interpolated.
 */
import { describe, expect, it } from 'vitest';
import { framesWithUpdates } from '../src/game/updates.ts';
import type { GameFrame } from '../src/game/types.ts';
import type { FrameUpdates } from '../src/rules/types.ts';
import { createRules } from '../src/rules/create.ts';
import { ofType } from './game-helpers.ts';
import { frame, lazerGame, play } from './lazer-helpers.ts';
import { applied } from './mods.ts';

const display = (interval: number) => ({ kind: 'display', interval }) as const;

/** All the frames `framesWithUpdates` gives, in order. */
function updated(frames: readonly GameFrame[], updates: FrameUpdates): GameFrame[] {
  return [...framesWithUpdates(frames, updates)];
}

/** Time, cursor and keys of each frame. */
function summary(frames: readonly GameFrame[]): [number, number | null, number | null, string][] {
  return frames.map((f) => [f.time, f.position?.x ?? null, f.position?.y ?? null, f.keys.join()]);
}

describe('framesWithUpdates', () => {
  const frames = [frame(0, 0, 0, ['left']), frame(20, 20, 40), frame(30, 20, 40)];

  it('leaves the frames alone when the game updates at frames only', () => {
    expect(updated(frames, { kind: 'frames' })).toEqual(frames);
  });

  it('makes the frames one at a time, telling the time of the next, and again from the start on each pass', () => {
    const sequence = framesWithUpdates(frames, display(10));
    const first = sequence[Symbol.iterator]();
    expect(first.peekTime()).toBe(0);
    expect(first.next().value?.time).toBe(0);
    expect(first.peekTime()).toBe(10);
    expect(first.peekTime()).toBe(10);
    expect(first.next().value?.time).toBe(10);
    expect([...first].map((f) => f.time)).toEqual([20, 30]);
    expect(first.peekTime()).toBeNull();
    expect(first.next().done).toBe(true);
    expect([...sequence].map((f) => f.time)).toEqual([0, 10, 20, 30]);
  });

  it('adds the display updates between frames, with the cursor interpolated and the earlier keys', () => {
    expect(summary(updated(frames, display(5)))).toEqual([
      [0, 0, 0, 'left'],
      [5, 5, 10, 'left'],
      [10, 10, 20, 'left'],
      [15, 15, 30, 'left'],
      [20, 20, 40, ''],
      [25, 20, 40, ''],
      [30, 20, 40, ''],
    ]);
  });

  it('counts the display updates from time 0 and adds none outside the frames or between frames at one time', () => {
    const uneven = [frame(3, 0, 0), frame(12, 9, 0), frame(12, 50, 50), frame(14, 50, 50)];
    expect(summary(updated(uneven, display(5)))).toEqual([
      [3, 0, 0, ''],
      [5, 2, 0, ''],
      [10, 7, 0, ''],
      [12, 9, 0, ''],
      [12, 50, 50, ''],
      [14, 50, 50, ''],
    ]);
  });

  it('moves the clock by a sixtieth of a second at most when a display update is more than 20 ms ahead', () => {
    // 60 Hz at 1.5 times the speed: 25 ms of beatmap time per update.
    const times = updated([frame(0, 0, 0), frame(60, 0, 0)], display(25)).map((f) => f.time);
    expect(times).toEqual([0, 1000 / 60, 25, 25 + 1000 / 60, 50, 60]);
  });

  it('cuts a step only when it is longer than 20 ms in single precision', () => {
    const times = (interval: number) =>
      updated([frame(0, 0, 0), frame(50, 0, 0)], display(interval)).map((f) => f.time);
    // lazer compares with `sixty_frame_time * 1.2f`: 20.00000079 ms, not 20.
    expect(times(20.0000002)).toEqual([0, 20.0000002, 40.0000004, 50]);
    expect(times(20.001)).toEqual([0, 1000 / 60, 20.001, 20.001 + 1000 / 60, 40.002, 50]);
  });

  it('interpolates in single precision', () => {
    const [, middle] = updated([frame(0, 0.1, 0), frame(3, 1.3, 0)], display(1));
    const t = Math.fround(1 / 3);
    expect(middle?.position?.x).toBe(
      Math.fround(Math.fround(0.1) + Math.fround(t * Math.fround(1.3 - Math.fround(0.1)))),
    );
  });

  it('keeps the cursor where it was across frames without one', () => {
    const keyOnly: GameFrame[] = [
      { time: 0, position: null, keys: [] },
      { time: 2, position: null, keys: ['left'] },
      frame(4, 10, 10, ['left']),
      { time: 6, position: null, keys: [] },
    ];
    expect(summary(updated(keyOnly, display(1)))).toEqual([
      [0, null, null, ''],
      [1, null, null, ''],
      [2, null, null, 'left'],
      [3, null, null, 'left'],
      [4, 10, 10, 'left'],
      [5, 10, 10, 'left'],
      [6, null, null, ''],
    ]);
  });

  it('interpolates towards a frame with a cursor after one without', () => {
    const gap: GameFrame[] = [
      frame(0, 0, 0),
      { time: 2, position: null, keys: [] },
      frame(4, 10, 10),
    ];
    expect(summary(updated(gap, display(1)))).toEqual([
      [0, 0, 0, ''],
      [1, 0, 0, ''],
      [2, null, null, ''],
      [3, 5, 5, ''],
      [4, 10, 10, ''],
    ]);
  });

  it('adds none next to a frame whose time is not a number', () => {
    const times = updated(
      [frame(0, 0, 0), frame(Number.NaN, 0, 0), frame(5, 0, 0)],
      display(1),
    ).map((f) => f.time);
    expect(times).toEqual([0, Number.NaN, 5]);
  });

  it('refuses an interval that is not positive', () => {
    expect(() => updated(frames, display(0))).toThrow(RangeError);
    expect(() => updated(frames, display(Number.NaN))).toThrow(RangeError);
  });
});

describe('the updates of the rules', () => {
  it('are the frames only for stable', () => {
    expect(createRules({ client: 'stable' }).updates).toEqual({ kind: 'frames' });
  });

  it("are lazer's display updates, in beatmap time", () => {
    // One update every millisecond by default.
    expect(createRules({ client: 'lazer' }).updates).toEqual(display(1));
    expect(
      createRules({ client: 'lazer', mods: applied('DT'), displayInterval: 1000 / 60 }).updates,
    ).toEqual(display((1000 / 60) * 1.5));
    expect(() => createRules({ client: 'lazer', displayInterval: -1 })).toThrow(RangeError);
    // Shorter than 0.1 ms would only make playing slower.
    expect(() => createRules({ client: 'lazer', displayInterval: 0.05 })).toThrow(RangeError);
    expect(createRules({ client: 'lazer', displayInterval: 0.1 }).updates).toEqual(display(0.1));
  });

  it('judge a slider tick between frames at the cursor of that moment', () => {
    // A slider from (100, 100) 280 px to the right, 1000 ms long, with a
    // tick at 1500 (at x 240), held throughout. The frame before the tick
    // follows the ball; the one after it is 160 px below it, outside the
    // follow circle (2.4 radii, 87.6 px). At the frames only, the tick is
    // judged at that frame and missed; with the display updates it is
    // judged at its own time, halfway (80 px from the ball), and hit. As
    // played before 2025-05-30: later releases judge ticks at the recorded
    // frames only (see lazer-recorded-frames.test.ts).
    const map = { hitObjects: ['100,100,1000,2,0,L|380:100,1,280'] };
    const frames = [
      frame(1000, 100, 100, ['left']),
      frame(1495, 238.6, 100, ['left']),
      frame(1505, 240, 260, ['left']),
      frame(2000, 380, 100, ['left']),
      frame(2010, 380, 100),
    ];
    const ticks = (played: readonly GameFrame[]) =>
      ofType(play(lazerGame(map, [], { playedAt: Date.UTC(2025, 4, 29) }), played), 'sliderPoint')
        .filter((point) => point.kind === 'tick')
        .map((point) => [point.time, point.hit]);
    expect(ticks(frames)).toEqual([[1505, false]]);
    expect(ticks(updated(frames, display(1)))).toEqual([[1500, true]]);
  });
});
