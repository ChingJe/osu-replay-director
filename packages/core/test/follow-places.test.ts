/**
 * The smoothing of the play's place on a leaderboard that follows it (`PlaceTimeline`): how long
 * a change takes by how many places it covers, how changes that overlap add up, that the result
 * stays inside the list, and that it is a function of the time alone.
 */
import { describe, expect, it } from 'vitest';
import { PlaceTimeline, easeInOutSine } from '../src/style-packs/run/follow-places.ts';
import type { Smoothing } from '../src/style-packs/run/follow-places.ts';
import type { LeaderboardPlace } from '../src/widgets/leaderboard-places.ts';

const START = Number.NEGATIVE_INFINITY;

/** A timeline from `[time, place, known?]`; the first entry is the place before anything. */
function timeline(...entries: [number, number, boolean?][]): PlaceTimeline {
  return new PlaceTimeline(
    entries.map(([time, place, known = true]): LeaderboardPlace => ({ time, place, known })),
  );
}

const SMOOTH = (duration: number): Smoothing => ({ duration, places: 4, stretch: 3 });

describe('how long a change of places takes', () => {
  // A jump of `places` places at 1000 ms from place 60: how long until it is over.
  const lengthOf = (places: number, duration: number): number => {
    const line = timeline([START, 60], [1000, 60 - places]);
    // The first millisecond at which the place is the new one (the search is bounded).
    for (let time = 1000; time < 1000 + 10 * duration; time++) {
      if (line.smoothed(time, SMOOTH(duration), 100)!.place === 60 - places) return time - 1000;
    }
    throw new Error('the jump does not end');
  };

  it.each([
    // Up to 4 places take the set time, then in proportion, up to 3 times it (12 places).
    [1, 300, 300],
    [4, 300, 300],
    [6, 300, 450],
    [8, 300, 600],
    [10, 300, 750],
    [12, 300, 900],
    [40, 300, 900],
    [4, 500, 500],
    [6, 500, 750],
    [8, 500, 1000],
    [10, 500, 1250],
    [12, 500, 1500],
  ])('is %i places at %i ms: %i ms', (places, duration, expected) => {
    expect(lengthOf(places, duration)).toBe(expected);
  });

  it('is halfway at half of the length', () => {
    const line = timeline([START, 30], [1000, 24]);
    expect(line.smoothed(1225, SMOOTH(300), 100)!.place).toBeCloseTo(27, 9);
    expect(line.smoothed(1000, SMOOTH(300), 100)!.place).toBe(30);
    expect(line.smoothed(999, SMOOTH(300), 100)!.place).toBe(30);
  });

  it('follows the places and the stretch of the pack', () => {
    const line = timeline([START, 30], [1000, 24]);
    const at = (time: number, smoothing: Smoothing): number =>
      line.smoothed(time, smoothing, 100)!.place;
    // 6 places with 2 places per length is 3 lengths of 100 ms, held to 2 by the stretch.
    expect(at(1200, { duration: 100, places: 2, stretch: 2 })).toBe(24);
    expect(at(1199, { duration: 100, places: 2, stretch: 2 })).toBeGreaterThan(24);
    // With a stretch of 1 every change takes the set time.
    expect(at(1100, { duration: 100, places: 4, stretch: 1 })).toBe(24);
    expect(at(1099, { duration: 100, places: 4, stretch: 1 })).toBeGreaterThan(24);
  });

  it('is no time at all with a duration of 0: the place is a step', () => {
    const line = timeline([START, 30], [1000, 24], [2000, 25]);
    expect(line.smoothed(999.9, SMOOTH(0), 100)!.place).toBe(30);
    expect(line.smoothed(1000, SMOOTH(0), 100)!.place).toBe(24);
    expect(line.smoothed(2500, SMOOTH(0), 100)!.place).toBe(25);
  });
});

describe('the places on the way', () => {
  it('passes every place between on a jump of several, in order', () => {
    const line = timeline([START, 10], [1000, 6]);
    const seen: number[] = [];
    for (let time = 1000; time <= 1300; time += 5)
      seen.push(line.smoothed(time, SMOOTH(300), 20)!.place);
    for (let i = 1; i < seen.length; i++) expect(seen[i]!).toBeLessThanOrEqual(seen[i - 1]!);
    expect(seen[0]).toBe(10);
    expect(seen.at(-1)).toBe(6);
    // Between 9 and 7 at some frame: the places are passed one after another, not in one jump.
    expect(seen.some((place) => place > 6.9 && place < 7.1)).toBe(true);
  });

  it('joins a new change to one that has not ended, without stopping', () => {
    // Two places at 1000 ms, one more at 1100 ms before the first has ended (300 ms).
    const line = timeline([START, 10], [1000, 8], [1100, 7]);
    const at = (time: number): number => line.smoothed(time, SMOOTH(300), 20)!.place;
    const first = 10 - 2 * easeInOutSine(100 / 300);
    expect(at(1100)).toBeCloseTo(first, 9);
    // No jump at the moment the second change starts, and the speed is not 0 there.
    expect(at(1100) - at(1099.9)).toBeLessThan(0);
    expect(at(1100.1) - at(1100)).toBeLessThan(0);
    // Both ended: the place is the new one.
    expect(at(1400)).toBe(7);
    // Part way, the two eased changes are added.
    expect(at(1250)).toBeCloseTo(10 - 2 * easeInOutSine(250 / 300) - easeInOutSine(150 / 300), 9);
  });

  it('turns back when the play falls and climbs again', () => {
    const line = timeline([START, 10], [1000, 6], [1200, 9]);
    const at = (time: number): number => line.smoothed(time, SMOOTH(300), 20)!.place;
    expect(at(1100)).toBeLessThan(10);
    expect(at(1100)).toBeGreaterThan(6);
    expect(at(2000)).toBe(9);
  });

  it('holds the place inside the list when changes of different lengths add up outside it', () => {
    // Found by search: a slow change down and a fast one up, whose eased sum goes above 8.
    const line = timeline([START, 8], [1139, 1], [1156, 5]);
    const at = (time: number): number => line.smoothed(time, SMOOTH(300), 8)!.place;
    const unclamped = (time: number): number => {
      const slow = 8 - 7 * easeInOutSine((time - 1139) / 525);
      return slow + 4 * easeInOutSine((time - 1156) / 300);
    };
    expect(unclamped(1270)).toBeGreaterThan(8);
    expect(at(1270)).toBe(8);
    for (let time = 1000; time < 2500; time += 7) {
      expect(at(time)).toBeGreaterThanOrEqual(0);
      expect(at(time)).toBeLessThanOrEqual(8);
    }
  });

  it('holds the place inside the list on a list shorter than the places it was made for', () => {
    expect(timeline([START, 30]).smoothed(0, SMOOTH(300), 12)!.place).toBe(12);
  });
});

describe('whether the place is known', () => {
  it('changes over the set time whatever the jump, and stays between 0 and 1', () => {
    // The place becomes known at 1000 ms while it climbs 12 places (900 ms).
    const line = timeline([START, 30, false], [1000, 18, true]);
    expect(line.smoothed(900, SMOOTH(300), 40)!.unknown).toBe(1);
    expect(line.smoothed(1150, SMOOTH(300), 40)!.unknown).toBeCloseTo(0.5, 9);
    expect(line.smoothed(1300, SMOOTH(300), 40)!.unknown).toBe(0);
    expect(line.smoothed(1300, SMOOTH(300), 40)!.place).toBeGreaterThan(18);
  });

  it('turns back to unknown when the play falls below the known scores again', () => {
    const line = timeline([START, 30, false], [1000, 18, true], [1100, 30, false]);
    const at = (time: number): number => line.smoothed(time, SMOOTH(300), 40)!.unknown;
    expect(at(1100)).toBeGreaterThan(0);
    expect(at(1100)).toBeLessThan(1);
    expect(at(1500)).toBe(1);
  });

  it('is the value of the last change without smoothing when the duration is 0', () => {
    const line = timeline([START, 30, false], [1000, 18, true]);
    expect(line.smoothed(999, SMOOTH(0), 40)!.unknown).toBe(1);
    expect(line.smoothed(1000, SMOOTH(0), 40)!.unknown).toBe(0);
  });
});

describe('the place as a function of the time', () => {
  /** A play of changes: pseudo-random but fixed, with several close together. */
  function play(): PlaceTimeline {
    let seed = 7;
    const next = (): number => {
      seed = (seed * 48271) % 2147483647;
      return seed / 2147483647;
    };
    const entries: [number, number, boolean][] = [[START, 40, false]];
    let time = 500;
    for (let i = 0; i < 300; i++) {
      time += next() < 0.3 ? next() * 60 : next() * 900;
      entries.push([time, Math.floor(next() * 41), next() < 0.8]);
    }
    return timeline(...entries);
  }

  it('is the same in any order of asking, from a fresh timeline each time', () => {
    const reference = play();
    const times = Array.from({ length: 400 }, (_, k) => k * 311.7 - 200);
    const forward = times.map((time) => reference.smoothed(time, SMOOTH(300), 40));
    const shuffled = [...times.keys()].sort((a, b) => ((a * 7919) % 401) - ((b * 7919) % 401));
    for (const index of shuffled) {
      expect(play().smoothed(times[index]!, SMOOTH(300), 40)).toEqual(forward[index]);
      expect(reference.smoothed(times[index]!, SMOOTH(300), 40)).toEqual(forward[index]);
    }
  });

  it('stays inside the list and between 0 and 1 for any run of changes', () => {
    const line = play();
    for (let time = 0; time < 130_000; time += 13) {
      const found = line.smoothed(time, SMOOTH(500), 40)!;
      expect(found.place).toBeGreaterThanOrEqual(0);
      expect(found.place).toBeLessThanOrEqual(40);
      expect(found.unknown).toBeGreaterThanOrEqual(0);
      expect(found.unknown).toBeLessThanOrEqual(1);
    }
  });

  it('moves continuously: no frame jumps more than the changes in it allow', () => {
    const line = play();
    // A change moves at most 40 places over at least 300 ms: 1 ms moves well under a place.
    let before = line.smoothed(0, SMOOTH(300), 40)!.place;
    for (let time = 1; time < 100_000; time++) {
      const place = line.smoothed(time, SMOOTH(300), 40)!.place;
      expect(Math.abs(place - before)).toBeLessThan(0.5);
      before = place;
    }
  });

  it('is the last place after the last change has ended, and the first before the first', () => {
    const line = timeline([START, 12], [1000, 3], [5000, 20]);
    expect(line.smoothed(-1e9, SMOOTH(300), 40)!.place).toBe(12);
    expect(line.smoothed(1e9, SMOOTH(300), 40)!.place).toBe(20);
  });

  it('has nothing to say without a change', () => {
    expect(timeline().smoothed(0, SMOOTH(300), 10)).toBeNull();
  });
});
