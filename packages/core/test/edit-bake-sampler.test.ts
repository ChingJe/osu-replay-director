import { describe, expect, it } from 'vitest';
import type { VideoClip, VideoTrack } from '../src/edit/edit-timeline.ts';
import { groupPivot } from '../src/edit/groups.ts';
import { frameTimes, PivotSampler } from '../src/edit/ops/group-members.ts';
import { findJumps, keptSamples, sampledProperty } from '../src/edit/ops/simplify.ts';
import { RECTS, FRAME, keyed } from './edit-bake-fixtures.ts';
import { element, gameplay, scene, timeline, videoGroup, videoTrack } from './edit-fixtures.ts';

/** A small deterministic generator (mulberry32). */
function random(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A group of three tracks with clips of every sort, some animated, some disabled, with transitions. */
function randomGroup(seed: number) {
  const r = random(seed);
  const pick = (low: number, high: number) => low + Math.floor(r() * (high - low + 1));
  const tracks: VideoTrack[] = [];
  for (let n = 0; n < 3; n++) {
    const clips: VideoClip[] = [];
    let at = pick(0, 4) * 500;
    for (let c = 0; c < pick(1, 4); c++) {
      const length = pick(3, 12) * 500;
      const id = `c${n}-${c}`;
      const kind = pick(0, 3);
      let clip: VideoClip;
      if (kind === 0) {
        clip = gameplay(id, at, 1000, 1000 + length, {
          transitionIn:
            clips.length > 0 && clips[clips.length - 1]!.kind === 'gameplay'
              ? { kind: 'crossfade', durationMs: 1000, align: 'center', fadeGameplaySound: false }
              : null,
        });
      } else if (kind === 1) clip = scene(id, at, Math.max(1000, length));
      else
        clip = element(id, r() < 0.5 ? 'custom-video' : 'custom-text', at, Math.max(100, length));
      const style = r();
      if (style < 0.5) {
        clip.transform.position = keyed<[number, number]>(
          [0, 0],
          [
            [0, [0, 0]],
            [length / 2, [pick(-200, 200), pick(-200, 200)]],
          ],
        );
        clip.transform.scale = keyed(1, [
          [0, 1],
          [length, 1 + r()],
        ]);
      } else if (style < 0.75) {
        clip.transform.position = { value: [pick(-50, 50), pick(-50, 50)], keys: [] };
        clip.transform.scale = { value: 0.5 + r(), keys: [] };
      }
      if (r() < 0.2) clip.disabled = true;
      if (clip.kind === 'gameplay' && clips.length > 0) {
        // Touching the clip before it is what makes a join.
        const before = clips[clips.length - 1]!;
        if (before.kind === 'gameplay')
          clip.start = before.start + (before.outPoint - before.inPoint);
        else clip.transitionIn = null;
      }
      clips.push(clip);
      at = clip.start + length + pick(0, 3) * 250;
    }
    tracks.push(videoTrack(`t${n}`, clips, { group: 'g', disabled: r() < 0.1, hidden: r() < 0.3 }));
  }
  return {
    tracks,
    fixed: r() < 0.25 ? ([pick(0, 1900), pick(0, 1000)] as [number, number]) : null,
  };
}

describe('PivotSampler', () => {
  it('gives exactly the pivot groupPivot gives, at any time', () => {
    let compared = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const { tracks, fixed } = randomGroup(seed);
      const group = videoGroup('g');
      group.adjust.pivot = fixed;
      // gameplay clips whose ranges do not fit the clips' own rule are fine here: no check is run.
      const line = timeline({ video: tracks, groups: [group] });
      const sampler = new PivotSampler(tracks, fixed, line.clockRate, FRAME, RECTS);
      for (let t = -500; t < 14_000; t += 130) {
        expect(sampler.at(t), `seed ${seed} t ${t}`).toStrictEqual(
          groupPivot(line, 'g', t, RECTS, FRAME),
        );
        compared++;
      }
    }
    expect(compared).toBeGreaterThan(5000);
  });

  it('lists where its members change', () => {
    const track = videoTrack('t', [
      element('a', 'custom-text', 1000, 2000),
      element('b', 'custom-text', 3000, 1000),
    ]);
    const sampler = new PivotSampler([track], null, 1, FRAME, RECTS);
    expect(sampler.edges).toStrictEqual([1000, 3000, 4000]);
    expect(sampler.membersAt(3000).map((clip) => clip.id)).toStrictEqual(['b']);
    expect(sampler.membersAt(999)).toStrictEqual([]);
  });
});

describe('frameTimes', () => {
  it('lists the frames of a span, a frame on a bound counting as on it', () => {
    expect(frameTimes(0, 100, 20)).toStrictEqual([0, 20, 40, 60, 80]);
    expect(frameTimes(10, 100, 20)).toStrictEqual([20, 40, 60, 80]);
    const sixty = 1000 / 60;
    expect(frameTimes(1000, 1000 + 3 * sixty, sixty)).toHaveLength(3);
    expect(frameTimes(5, 6, 20)).toStrictEqual([]);
  });
});

describe('simplifying samples', () => {
  const times = (n: number) => Array.from({ length: n }, (_, i) => i * 20);

  it('keeps the ends of a straight line', () => {
    const t = times(50);
    const values = t.map((x) => [x * 0.1]);
    expect(keptSamples(t, values, new Array<boolean>(50).fill(false), 0.01)).toStrictEqual([0, 49]);
  });

  it('keeps every sample the line would miss by more than the tolerance, and none else needed', () => {
    const r = random(7);
    for (let round = 0; round < 40; round++) {
      const n = 20 + Math.floor(r() * 300);
      const t = times(n);
      let v = 0;
      const values = t.map(() => {
        v += (r() - 0.5) * 3;
        return [v];
      });
      const tolerance = 0.05 + r();
      const kept = keptSamples(t, values, new Array<boolean>(n).fill(false), tolerance);
      expect(kept[0]).toBe(0);
      expect(kept[kept.length - 1]).toBe(n - 1);
      for (let k = 0; k + 1 < kept.length; k++) {
        const a = kept[k]!;
        const b = kept[k + 1]!;
        for (let i = a; i <= b; i++) {
          const line =
            values[a]![0]! +
            ((values[b]![0]! - values[a]![0]!) * (t[i]! - t[a]!)) / (t[b]! - t[a]!);
          expect(Math.abs(values[i]![0]! - line)).toBeLessThanOrEqual(tolerance + 1e-12);
        }
      }
    }
  });

  it('measures a position by its distance, not by one axis', () => {
    const t = times(3);
    // The middle sample is 0.06 off the line in y only: more than 0.05.
    expect(
      keptSamples(
        t,
        [
          [0, 0],
          [10, 0.06],
          [20, 0],
        ],
        [false, false, false],
        0.05,
      ),
    ).toStrictEqual([0, 1, 2]);
    expect(
      keptSamples(
        t,
        [
          [0, 0],
          [10, 0.04],
          [20, 0],
        ],
        [false, false, false],
        0.05,
      ),
    ).toStrictEqual([0, 2]);
  });

  it('keeps both sides of a jump and holds the value before it', () => {
    const t = times(8);
    const values = t.map((_, i) => [i < 4 ? i : 10 + i]);
    const jumps = findJumps(t, values, [70], 0.1);
    expect(jumps).toStrictEqual([false, false, false, true, false, false, false, false]);
    const property = sampledProperty(t, values, jumps, 0.01, 0, (s) => s[0]!);
    expect(property.keys.map((key) => [key.at, key.value, key.curve === 'hold'])).toStrictEqual([
      [0, 0, false],
      [60, 3, true],
      [80, 14, false],
      [140, 17, false],
    ]);
  });

  it('finds a jump only where an event is and the value really changes', () => {
    const t = times(4);
    const values = [[0], [5], [5.01], [9]];
    expect(findJumps(t, values, [], 0.1)).toStrictEqual([false, false, false, false]);
    expect(findJumps(t, values, [20], 0.1)).toStrictEqual([true, false, false, false]);
    expect(findJumps(t, values, [30], 0.1)).toStrictEqual([false, false, false, false]);
    expect(findJumps(t, values, [20, 50], 0.1)).toStrictEqual([true, false, true, false]);
    // An event on a sample belongs to the gap before it.
    expect(findJumps(t, values, [40], 0.1)).toStrictEqual([false, false, false, false]);
  });

  it('turns samples that never leave the tolerance into a constant', () => {
    const t = times(5);
    const flat = sampledProperty(
      t,
      t.map((_, i) => [1 + i * 1e-5]),
      new Array<boolean>(5).fill(false),
      1e-3,
      0,
      (s) => s[0]!,
    );
    expect(flat).toStrictEqual({ value: 1, keys: [] });
  });
});
