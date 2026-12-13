import { describe, expect, it } from 'vitest';
import { decodeStoryboard } from '../src/storyboard/decode.ts';
import { LivingIndex } from '../src/storyboard/living.ts';
import { createSampler, sampleStoryboard } from '../src/storyboard/sample.ts';

/** A small deterministic random sequence, so that a failure can be repeated. */
function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

/** `count` sprites with lives of every length from 1 ms to the whole of 40 minutes. */
function crowd(count: number): string {
  const next = random(7);
  const lines = ['[Events]'];
  for (let i = 0; i < count; i++) {
    const layer = ['Background', 'Foreground', 'Pass', 'Fail', 'Overlay'][Math.floor(next() * 5)]!;
    const start = Math.floor(next() * 2_400_000);
    const kind = next();
    // a few very long lives, some of seconds, most of fractions of a second
    const life =
      kind < 0.01
        ? 2_400_000
        : kind < 0.2
          ? Math.floor(next() * 60_000) + 1
          : Math.floor(next() * 900) + 1;
    lines.push(`Sprite,${layer},Centre,"s${i}.png",${i % 600},${i % 400}`);
    lines.push(` F,0,${start},${start + life},1,1`);
    if (kind > 0.95) lines.push(' L,0,3', `  MX,0,${start},${start + 40},0,10`);
  }
  return lines.join('\n');
}

describe('the objects alive at a time', () => {
  const storyboard = decodeStoryboard(crowd(24_000));

  it('holds all 24,000 sprites', () => {
    expect(storyboard.objects).toHaveLength(24_000);
  });

  it('finds the same objects as looking at every one, in draw order', () => {
    const index = new LivingIndex(storyboard.objects);
    const next = random(11);
    const edges = storyboard.objects
      .slice(0, 40)
      .flatMap((o) => [o.startTime, o.endTimeForDisplay]);
    const times = [...edges, ...Array.from({ length: 300 }, () => next() * 2_500_000 - 50_000)];
    let nonEmpty = 0;
    for (const time of times) {
      const expected = storyboard.objects.filter(
        (object) => time >= object.startTime && time < object.endTimeForDisplay,
      );
      const found = index.at(time);
      if (expected.length > 0) nonEmpty++;
      expect(
        found.map((o) => o.order),
        `t = ${time}`,
      ).toEqual(expected.map((o) => o.order));
    }
    // the check is not vacuous: most of the times have something alive
    expect(nonEmpty).toBeGreaterThan(times.length * 0.8);
  });

  it('answers the same for a time however it was reached', () => {
    const sampler = createSampler(storyboard);
    const times = [5000, 1_200_000, 5000, 37, 1_200_000];
    const results = times.map((time) =>
      JSON.stringify(sampler(time).map((s) => [s.object.order, s.state])),
    );
    expect(results[0]).toBe(results[2]);
    expect(results[1]).toBe(results[4]);
    expect(
      JSON.stringify(sampleStoryboard(storyboard, 5000).map((s) => [s.object.order, s.state])),
    ).toBe(results[0]);
  });
});

describe('an empty storyboard', () => {
  it('has nothing alive', () => {
    const index = new LivingIndex(decodeStoryboard('[Events]').objects);
    expect(index.at(1000)).toEqual([]);
  });
});
