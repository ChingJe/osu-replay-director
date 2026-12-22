import { describe, expect, it } from 'vitest';
import type { TimingPoint } from '../src/beatmap/types.ts';
import { createTimingLookup } from '../src/objects/timing.ts';
import { SampleSet } from '../src/types.ts';

function red(time: number, beatLength: number, extra: Partial<TimingPoint> = {}): TimingPoint {
  return {
    time,
    beatLength,
    meter: 4,
    sampleSet: SampleSet.Normal,
    sampleIndex: 0,
    volume: 100,
    uninherited: true,
    effects: 0,
    ...extra,
  };
}

function green(time: number, beatLength: number, extra: Partial<TimingPoint> = {}): TimingPoint {
  return { ...red(time, beatLength, extra), uninherited: false };
}

describe('createTimingLookup', () => {
  it('falls back to defaults without any timing point', () => {
    const lookup = createTimingLookup([]);
    expect(lookup.timingPointAt(1000).beatLength).toBe(1000);
    expect(lookup.sliderVelocityAt(1000)).toBe(1);
    expect(lookup.samplePointAt(1000)).toMatchObject({
      sampleSet: SampleSet.None,
      sampleIndex: 0,
      volume: 100,
    });
  });

  it('finds the red line in effect, inclusive of its own time', () => {
    const lookup = createTimingLookup([red(1000, 500), red(5000, 400)]);
    expect(lookup.timingPointAt(1000).beatLength).toBe(500);
    expect(lookup.timingPointAt(4999).beatLength).toBe(500);
    expect(lookup.timingPointAt(5000).beatLength).toBe(400);
    expect(lookup.timingPointAt(99999).beatLength).toBe(400);
  });

  it('uses the first red line for times before it', () => {
    const lookup = createTimingLookup([red(1000, 500), red(5000, 400)]);
    expect(lookup.timingPointAt(-500).beatLength).toBe(500);
    expect(lookup.timingPointAt(999).beatLength).toBe(500);
  });

  it('keeps the time signature of red lines, 4/4 when it is not usable', () => {
    const lookup = createTimingLookup([
      red(0, 500, { meter: 3 }),
      red(1000, 500, { meter: 0 }),
      red(2000, 500, { meter: 7 }),
      green(2500, -50, { meter: 5 }),
    ]);
    expect(lookup.timing.map((section) => section.meter)).toEqual([3, 4, 7]);
    expect(lookup.timingPointAt(2600).meter).toBe(7);
    expect(createTimingLookup([]).timingPointAt(0).meter).toBe(4);
  });

  it('ignores green lines when looking up the beat length', () => {
    const lookup = createTimingLookup([red(0, 500), green(2000, -50)]);
    expect(lookup.timingPointAt(3000)).toEqual({ time: 0, beatLength: 500, meter: 4 });
  });

  it('derives slider velocity from green lines', () => {
    const lookup = createTimingLookup([
      red(0, 500),
      green(1000, -50),
      green(2000, -200),
      green(3000, -100),
    ]);
    expect(lookup.sliderVelocityAt(999)).toBe(1);
    expect(lookup.sliderVelocityAt(1000)).toBe(2);
    expect(lookup.sliderVelocityAt(2500)).toBe(0.5);
    expect(lookup.sliderVelocityAt(3000)).toBe(1);
  });

  it('clamps slider velocity to 0.1..10', () => {
    const lookup = createTimingLookup([red(0, 500), green(1000, -1), green(2000, -10000)]);
    expect(lookup.sliderVelocityAt(1000)).toBe(10);
    expect(lookup.sliderVelocityAt(2000)).toBe(0.1);
  });

  it('accepts the exact clamp boundaries', () => {
    const lookup = createTimingLookup([red(0, 500), green(1000, -10), green(2000, -1000)]);
    expect(lookup.sliderVelocityAt(1000)).toBe(10);
    expect(lookup.sliderVelocityAt(2000)).toBe(0.1);
  });

  it('has no slider ticks where a green line gives no number, at velocity 1', () => {
    const lookup = createTimingLookup([
      red(0, 500),
      green(1000, Number.NaN, { volume: 30, effects: 1 }),
      green(2000, -50),
      green(3000, Number.NaN),
      red(4000, 500),
    ]);
    expect([500, 1000, 2000, 3000, 4000].map((time) => lookup.sliderTicksAt(time))).toEqual([
      true,
      false,
      true,
      false,
      true,
    ]);
    expect(lookup.sliderVelocityAt(1000)).toBe(1);
    expect(lookup.samplePointAt(1000).volume).toBe(30);
    expect(lookup.kiaiAt(1000)).toBe(true);
    expect(lookup.timingPointAt(1000).beatLength).toBe(500);
  });

  it('resets slider velocity to 1 at a red line', () => {
    const lookup = createTimingLookup([red(0, 500), green(1000, -50), red(2000, 400)]);
    expect(lookup.sliderVelocityAt(1999)).toBe(2);
    expect(lookup.sliderVelocityAt(2000)).toBe(1);
  });

  it('uses velocity 1 before the first timing point, even when a green line follows', () => {
    const lookup = createTimingLookup([green(1000, -50), red(1000, 500)]);
    expect(lookup.sliderVelocityAt(500)).toBe(1);
    expect(lookup.timingPointAt(500).beatLength).toBe(500);
  });

  it('lets a green line override a red line at the same time, in either order', () => {
    const redFirst = createTimingLookup([
      red(1000, 500, { volume: 80 }),
      green(1000, -50, { volume: 30, sampleSet: SampleSet.Soft, sampleIndex: 2 }),
    ]);
    const greenFirst = createTimingLookup([
      green(1000, -50, { volume: 30, sampleSet: SampleSet.Soft, sampleIndex: 2 }),
      red(1000, 500, { volume: 80 }),
    ]);
    for (const lookup of [redFirst, greenFirst]) {
      expect(lookup.timingPointAt(1000).beatLength).toBe(500);
      expect(lookup.sliderVelocityAt(1000)).toBe(2);
      expect(lookup.samplePointAt(1000)).toEqual({
        time: 1000,
        sampleSet: SampleSet.Soft,
        sampleIndex: 2,
        volume: 30,
      });
    }
  });

  it('prefers the last of several green lines at the same time', () => {
    const lookup = createTimingLookup([red(0, 500), green(1000, -50), green(1000, -25)]);
    expect(lookup.sliderVelocityAt(1000)).toBe(4);
  });

  it('prefers the first of several red lines at the same time', () => {
    const lookup = createTimingLookup([red(1000, 500), red(1000, 250)]);
    expect(lookup.timingPointAt(1000).beatLength).toBe(500);
  });

  it('uses the first sample point for times before it', () => {
    const lookup = createTimingLookup([
      red(1000, 500, { sampleSet: SampleSet.Drum, sampleIndex: 3, volume: 40 }),
      green(2000, -100, { sampleSet: SampleSet.Soft, volume: 70 }),
    ]);
    expect(lookup.samplePointAt(0)).toMatchObject({
      sampleSet: SampleSet.Drum,
      sampleIndex: 3,
      volume: 40,
    });
    expect(lookup.samplePointAt(2000)).toMatchObject({ sampleSet: SampleSet.Soft, volume: 70 });
  });

  it('sorts points that are out of order in the file', () => {
    const lookup = createTimingLookup([red(5000, 400), red(1000, 500), green(3000, -50)]);
    expect(lookup.timingPointAt(2000).beatLength).toBe(500);
    expect(lookup.timingPointAt(6000).beatLength).toBe(400);
    expect(lookup.sliderVelocityAt(4000)).toBe(2);
    expect(lookup.sliderVelocityAt(5000)).toBe(1);
  });

  it('clamps beat lengths to 6..60000 ms', () => {
    const lookup = createTimingLookup([red(0, 0), red(1000, 1e9)]);
    expect(lookup.timingPointAt(0).beatLength).toBe(6);
    expect(lookup.timingPointAt(1000).beatLength).toBe(60000);
  });

  it('reports kiai time', () => {
    const lookup = createTimingLookup([
      red(1000, 500),
      green(2000, -100, { effects: 1 }),
      green(3000, -100, { effects: 8 }),
      red(4000, 500, { effects: 9 }),
    ]);
    expect(lookup.kiaiAt(0)).toBe(false);
    expect(lookup.kiaiAt(1999)).toBe(false);
    expect(lookup.kiaiAt(2000)).toBe(true);
    expect(lookup.kiaiAt(3000)).toBe(false);
    expect(lookup.kiaiAt(4000)).toBe(true);
    expect(createTimingLookup([]).kiaiAt(0)).toBe(false);
  });

  it('takes kiai from the green line when a red line shares its time', () => {
    const lookup = createTimingLookup([red(1000, 500, { effects: 1 }), green(1000, -100)]);
    expect(lookup.kiaiAt(1000)).toBe(false);
  });

  it('adds the time offset to every point', () => {
    const lookup = createTimingLookup([red(1000, 500), green(2000, -50)], 24);
    expect(lookup.timing[0]!.time).toBe(1024);
    expect(lookup.sliderVelocityAt(2023)).toBe(1);
    expect(lookup.sliderVelocityAt(2024)).toBe(2);
  });
});
