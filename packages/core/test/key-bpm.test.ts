/**
 * How fast a key is pressed (`k1.bpm`, `k2.bpm`): the mean of the last four intervals of a run of
 * presses, falling while the key is idle and 0 after a second, in half-beat BPM, in real time.
 */
import { describe, expect, it } from 'vitest';
import type { KeyPairPresses, KeyPress } from '../src/hud/key-record.ts';
import { keyBpmAt } from '../src/widgets/key-bpm.ts';

/** A key whose presses go down at `downs` (beatmap ms) and are held 30 ms. */
function key(downs: readonly number[]): KeyPress[] {
  return downs.map((down, index) => ({ down, up: down + 30, count: index + 1 }));
}

/** The first key with `first`, the second with `second`. */
function keys(first: readonly number[], second: readonly number[] = []): KeyPairPresses {
  return [key(first), key(second)];
}

/** Press times every `interval` ms from `start`, `count` of them. */
function every(interval: number, count: number, start = 0): number[] {
  return Array.from({ length: count }, (_, index) => start + index * interval);
}

describe('keyBpmAt', () => {
  it('is 0 for a key that was never pressed, or not yet', () => {
    expect(keyBpmAt(keys([]), 0, 5000, 1)).toBe(0);
    expect(keyBpmAt(keys([1000, 1100]), 0, 999, 1)).toBe(0);
    expect(keyBpmAt(keys([1000, 1100]), 0, -5, 1)).toBe(0);
  });

  it('is 0 for a single press: a run needs two', () => {
    expect(keyBpmAt(keys([1000]), 0, 1000, 1)).toBe(0);
    expect(keyBpmAt(keys([1000]), 0, 1200, 1)).toBe(0);
  });

  it('is the presses per minute halved: one key tapping 1/2 notes at 200 BPM reads 200', () => {
    // 1/2 notes at 200 BPM: a press every 60000 / 200 / 2 = 150 ms.
    const presses = keys(every(150, 12));
    expect(keyBpmAt(presses, 0, 150 * 11, 1)).toBeCloseTo(200, 9);
    expect(keyBpmAt(keys(every(300, 12)), 0, 300 * 11, 1)).toBeCloseTo(100, 9);
  });

  it('reads 200 for each of two keys alternating 1/4 notes at 200 BPM', () => {
    // 1/4 notes at 200 BPM: a note every 75 ms, so each key every 150 ms.
    const first = every(150, 12);
    const second = every(150, 12, 75);
    const presses = keys(first, second);
    expect(keyBpmAt(presses, 0, 150 * 11, 1)).toBeCloseTo(200, 9);
    expect(keyBpmAt(presses, 1, 150 * 11 + 75, 1)).toBeCloseTo(200, 9);
  });

  it('reads the key it is asked for', () => {
    const presses = keys(every(200, 8), every(400, 8));
    expect(keyBpmAt(presses, 0, 1400, 1)).toBeCloseTo(150, 9);
    expect(keyBpmAt(presses, 1, 2800, 1)).toBeCloseTo(75, 9);
  });

  it('counts the last four intervals of a run, no more', () => {
    // Slow, slow, then four intervals of 100 ms: only the 100 ms ones count.
    const presses = keys([0, 400, 800, 900, 1000, 1100, 1200]);
    expect(keyBpmAt(presses, 0, 1200, 1)).toBeCloseTo(300, 9);
    // One interval further back would change the mean: three of 100 and one of 400.
    expect(keyBpmAt(presses, 0, 1100, 1)).toBeCloseTo(60000 / 175 / 2, 9);
  });

  it('is the mean of the intervals, not of the speeds', () => {
    // Intervals 100, 100, 100, 500: mean 200 ms.
    expect(keyBpmAt(keys([0, 100, 200, 300, 800]), 0, 800, 1)).toBeCloseTo(150, 9);
  });

  it('with fewer than four intervals uses those it has', () => {
    expect(keyBpmAt(keys([0, 200]), 0, 200, 1)).toBeCloseTo(150, 9);
    expect(keyBpmAt(keys([0, 200, 500]), 0, 500, 1)).toBeCloseTo(60000 / 250 / 2, 9);
  });

  it('falls while the key is idle, the time since the last press counting as the interval', () => {
    const presses = keys(every(150, 5));
    const last = 600;
    const at = (idle: number) => keyBpmAt(presses, 0, last + idle, 1);
    expect(at(0)).toBeCloseTo(200, 9);
    // Idle for less than the usual interval changes nothing.
    expect(at(100)).toBeCloseTo(200, 9);
    expect(at(150)).toBeCloseTo(200, 9);
    // Longer than that, the idle time is the interval: 300 ms gives half the speed.
    expect(at(300)).toBeCloseTo(100, 9);
    expect(at(500)).toBeCloseTo(60, 9);
    expect(at(1000)).toBeCloseTo(30, 9);
    // It never rises while idle.
    let before = Infinity;
    for (let idle = 0; idle <= 1000; idle += 10) {
      const value = at(idle);
      expect(value).toBeLessThanOrEqual(before);
      before = value;
    }
  });

  it('is 0 when the key has been idle for more than a second', () => {
    const presses = keys(every(150, 5));
    expect(keyBpmAt(presses, 0, 600 + 1000, 1)).toBeCloseTo(30, 9);
    expect(keyBpmAt(presses, 0, 600 + 1000.001, 1)).toBe(0);
    expect(keyBpmAt(presses, 0, 600 + 5000, 1)).toBe(0);
  });

  it('starts a new run after a pause of more than a second', () => {
    // A fast run, a pause of 1,500 ms, then one more press: the new run has no interval yet.
    const presses = keys([...every(100, 5), 400 + 1500]);
    expect(keyBpmAt(presses, 0, 1900, 1)).toBe(0);
    // With a second press the new run speaks for itself, whatever came before.
    const more = keys([...every(100, 5), 1900, 2200]);
    expect(keyBpmAt(more, 0, 2200, 1)).toBeCloseTo(100, 9);
  });

  it('keeps one run across a pause of exactly a second, and ends it above', () => {
    // Intervals 100, 100, then 1000 exactly: still one run, mean 400 ms.
    const kept = keys([0, 100, 200, 1200]);
    expect(keyBpmAt(kept, 0, 1200, 1)).toBeCloseTo(60000 / 400 / 2, 9);
    // 1001: the last press is alone.
    expect(keyBpmAt(keys([0, 100, 200, 1201]), 0, 1201, 1)).toBe(0);
  });

  it('ignores presses that have not gone down yet', () => {
    const presses = keys([0, 150, 300, 450, 600]);
    expect(keyBpmAt(presses, 0, 300, 1)).toBeCloseTo(200, 9);
    expect(keyBpmAt(presses, 0, 299.9, 1)).toBeCloseTo(keyBpmAt(keys([0, 150]), 0, 299.9, 1), 9);
    // At the very moment of a press it is counted.
    expect(keyBpmAt(presses, 0, 450, 1)).toBeCloseTo(200, 9);
  });

  it('counts real time, so a speed mod shows the speed that is heard', () => {
    // Presses 150 beatmap ms apart at rate 1.5 are 100 real ms apart: 300.
    const presses = keys(every(150, 8));
    expect(keyBpmAt(presses, 0, 150 * 7, 1.5)).toBeCloseTo(300, 9);
    // The pause that ends a run is a second of real time: 1,400 beatmap ms are 933 real ms.
    const slow = keys([0, 100, 1500]);
    expect(keyBpmAt(slow, 0, 1500, 1.5)).toBeGreaterThan(0);
    expect(keyBpmAt(slow, 0, 1500, 1)).toBe(0);
    // And a key idle 1,400 beatmap ms is still within the second at 1.5x, and past it at 1x.
    expect(keyBpmAt(keys([0, 100]), 0, 1500, 1.5)).toBeGreaterThan(0);
    expect(keyBpmAt(keys([0, 100]), 0, 1500, 1)).toBe(0);
    // Half time (0.75): 150 beatmap ms is 200 real ms.
    expect(keyBpmAt(presses, 0, 150 * 7, 0.75)).toBeCloseTo(150, 9);
  });

  it('is the same however the time was reached', () => {
    const presses = keys([0, 120, 250, 400, 560, 1900, 2000, 2150]);
    const times = [2150, 100, 560, 2050, 0, 1800, 2150, 300];
    const first = times.map((time) => keyBpmAt(presses, 0, time, 1.2));
    const again = [...times].reverse().map((time) => keyBpmAt(presses, 0, time, 1.2));
    expect(again).toEqual([...first].reverse());
    for (let round = 0; round < 3; round++) {
      expect(times.map((time) => keyBpmAt(presses, 0, time, 1.2))).toEqual(first);
    }
  });

  it('does not depend on how long the key is held, or on a press that never ends', () => {
    const held: KeyPairPresses = [
      [
        { down: 0, up: 140, count: 1 },
        { down: 150, up: Number.POSITIVE_INFINITY, count: 2 },
      ],
      [],
    ];
    expect(keyBpmAt(held, 0, 150, 1)).toBeCloseTo(200, 9);
  });

  it('is 0 for two presses at the same moment rather than infinite', () => {
    expect(keyBpmAt(keys([100, 100]), 0, 100, 1)).toBe(0);
    expect(Number.isFinite(keyBpmAt(keys([100, 100, 100, 150]), 0, 150, 1))).toBe(true);
  });

  it('does not count presses at one instant as an interval', () => {
    // Only the simultaneous presses: no interval at all, so no speed, now or a moment later.
    for (const time of [100, 101, 150, 600]) {
      expect(keyBpmAt(keys([100, 100]), 0, time, 1)).toBe(0);
    }
    // A zero gap among real intervals leaves the mean of the real ones (150 ms: 200).
    expect(keyBpmAt(keys([0, 150, 150, 300]), 0, 300, 1)).toBeCloseTo(200, 9);
  });

  it('finds its place among a long list of presses', () => {
    const presses = keys(every(150, 5000));
    expect(keyBpmAt(presses, 0, 150 * 2500, 1)).toBeCloseTo(200, 9);
    expect(keyBpmAt(presses, 0, 150 * 4999, 1)).toBeCloseTo(200, 9);
    expect(keyBpmAt(presses, 0, 150 * 5000 + 2000, 1)).toBe(0);
  });
});
