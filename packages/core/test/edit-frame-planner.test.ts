// `FramePlanner` against the plan as it was made one call at a time (`legacyFramePlan`): on random
// time lines (clips and gaps, dissolves and dips on edges and joins, cards, failure effects,
// pictures and videos with speeds, hidden and disabled tracks and clips, fades, keyframes, a play
// at another rate, a range with its fade), every frame and subframe of every motion blur setting
// has the same plan to the last bit, the same sessions read at the same times in the same order,
// and the same keys; and the frames a run of the planner says have the same clips do. The frames
// that are looked at are found from the clips and the transition windows, not from the planner's
// own list of boundaries, and the first seconds of some time lines are swept frame by frame, so a
// boundary the planner left out cannot go unseen.
import { describe, expect, it } from 'vitest';
import { frameTime, subframeTimes } from '../src/export/frame-clock.ts';
import { clipLayers, framePlanAt } from '../src/edit/frame-plan.ts';
import { FramePlanner } from '../src/edit/plan/planner.ts';
import { legacyAdvance, legacyFramePlan, legacyKeys } from './legacy-frame-plan.ts';
import { random } from '../../../test-support/random.ts';
import { BLURS, framesToCheck, randomInput, same } from './random-plan-input.ts';

const CASES = 60;

/** Frames at the start of a time line that are swept one by one. */
const SWEEP_MS = 10_000;

describe('FramePlanner against the plan made one call at a time', () => {
  for (const fps of [30, 60]) {
    it(
      `gives the same plans, reads and keys for every frame and subframe at ${fps} fps`,
      { timeout: 120_000 },
      () => {
        let layers = 0;
        let reads = 0;
        const seen = new Map<string, number>();
        for (let seed = 1; seed <= CASES; seed++) {
          const input = randomInput(seed * 7 + fps, fps);
          const planner = new FramePlanner(input);
          const r = random(seed);
          for (const index of framesToCheck(input, fps, r)) {
            const whole = frameTime(index, fps);
            const at = planner.select(whole);
            const keys = new Set<string>();
            for (const blur of BLURS) {
              for (const time of subframeTimes(index, fps, blur)) {
                const reference = legacyFramePlan(input, time, whole);
                same(planner.plan(at, time), reference, `plan ${seed} ${index} ${time}`);
                same(framePlanAt(input, time, whole), reference, `framePlanAt ${seed} ${index}`);
                const advance = legacyAdvance(reference);
                same(planner.advance(at, time), advance, `advance ${seed} ${index} ${time}`);
                // The elements keep nothing from one frame to the next, so they are no keys any more.
                for (const key of legacyKeys(reference.layers)) {
                  if (!key.startsWith('element:')) keys.add(key);
                }
                layers += reference.layers.length;
                for (const layer of reference.layers) {
                  seen.set(layer.kind, (seen.get(layer.kind) ?? 0) + 1);
                }
                if (reference.fadeToBlack > 0)
                  seen.set('rangeFade', (seen.get('rangeFade') ?? 0) + 1);
                reads += advance.reads.length;
              }
            }
            expect([...at.choice.keys].sort(), `keys ${seed} ${index}`).toEqual([...keys].sort());
          }
        }
        // The random time lines do draw things.
        expect(layers).toBeGreaterThan(1000);
        expect(reads).toBeGreaterThan(500);
        for (const kind of [
          'play',
          'element',
          'scene',
          'fail',
          'background',
          'dissolve',
          'cover',
          'rangeFade',
        ]) {
          expect(seen.get(kind) ?? 0, kind).toBeGreaterThan(20);
        }
      },
    );

    // Every frame of the first seconds, in order and backwards (the frame a run's choice is made
    // for is the first one asked, so the two directions make it at different frames).
    it(`gives the plan of every frame of the first seconds, at ${fps} fps`, () => {
      let compared = 0;
      for (let seed = 1; seed <= 60; seed++) {
        const input = randomInput(seed * 13 + fps, fps);
        const frames = Math.ceil((SWEEP_MS * fps) / 1000);
        for (const backwards of [false, true]) {
          const planner = new FramePlanner(input);
          for (let n = 0; n < frames; n++) {
            const index = backwards ? frames - 1 - n : n;
            const time = frameTime(index, fps);
            const at = planner.select(time);
            same(planner.plan(at, time), legacyFramePlan(input, time, time), `${seed} ${index}`);
            compared++;
          }
        }
      }
      expect(compared).toBeGreaterThan(20_000);
    });

    it(`says where a run of frames with the same clips begins, at ${fps} fps`, () => {
      let longest = 0;
      for (let seed = 1; seed <= CASES; seed++) {
        const input = randomInput(seed * 11 + fps, fps);
        const planner = new FramePlanner(input);
        const r = random(seed + 1000);
        // What each frame shows (the clips and the layers' tracks), worked out once.
        const shown = new Map<number, string>();
        const sameAs = (frame: number): string => {
          let kept = shown.get(frame);
          if (kept === undefined) {
            const time = frameTime(frame, fps);
            const plan = legacyFramePlan(input, time, time);
            kept =
              JSON.stringify(clipLayers(plan.layers).map((layer) => [layer.kind, layer.clipId])) +
              JSON.stringify(plan.layers.map((layer) => [layer.kind, layer.track]));
            shown.set(frame, kept);
          }
          return kept;
        };
        for (const index of framesToCheck(input, fps, r)) {
          const floor = Math.max(0, index - 3000);
          const first = planner.runFrom(index, floor, (n) => frameTime(n, fps));
          expect(first).toBeGreaterThanOrEqual(floor);
          expect(first).toBeLessThanOrEqual(index);
          // Every frame of the run, not a sample: a run claims all of its frames.
          for (let frame = first; frame <= index; frame++) {
            expect(sameAs(frame), `${seed} frame ${frame} of the run to ${index}`).toBe(
              sameAs(index),
            );
          }
          longest = Math.max(longest, index - first);
        }
      }
      // Some runs are long: the search has something to skip.
      expect(longest).toBeGreaterThan(100);
    });
  }
});
