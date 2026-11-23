// What a renderer asks of the planner for each frame (`goThroughFrame`, `subframePlans`,
// `planAtFrame`, `frameKeysOf`) against the plan made one call at a time, on random time lines at
// both frame rates and every motion blur setting: the subframes of a frame are chosen for by the
// frame's time (so those across a dip's middle show one clip), the calls come in the order the
// compositor takes them, and the keys and runs are those of the frame rate asked for.
import { describe, expect, it } from 'vitest';
import { frameTime, subframeTimes } from '../src/export/frame-clock.ts';
import {
  frameKeysOf,
  goThroughFrame,
  planAtFrame,
  subframePlans,
} from '../src/export/frame-steps.ts';
import type { AdvanceSink } from '../src/export/frame-steps.ts';
import type { FrameAdvance } from '../src/edit/plan/advance.ts';
import { FramePlanner } from '../src/edit/plan/planner.ts';
import { legacyAdvance, legacyFramePlan, legacyKeys } from './legacy-frame-plan.ts';
import { random } from '../../../test-support/random.ts';
import { BLURS, changeTimes, framesToCheck, randomInput, same } from './random-plan-input.ts';

const CASES = 40;

/** What a sink was asked, in order. */
type Call =
  { kind: 'begin' } | { kind: 'advance'; step: FrameAdvance; time: number } | { kind: 'end' };

function recording(): { sink: AdvanceSink; calls: Call[] } {
  const calls: Call[] = [];
  const sink: AdvanceSink = {
    beginFrame: () => calls.push({ kind: 'begin' }),
    advanceFrame: (step, time) => calls.push({ kind: 'advance', step, time }),
    endFrame: () => calls.push({ kind: 'end' }),
  };
  return { sink, calls };
}

/** The keys of a frame as the plan made one call at a time gives them (elements are none). */
function legacyFrameKeys(
  input: Parameters<typeof legacyFramePlan>[0],
  index: number,
  fps: number,
): Set<string> {
  const whole = frameTime(index, fps);
  const keys = new Set<string>();
  for (const blur of BLURS) {
    for (const time of subframeTimes(index, fps, blur)) {
      for (const key of legacyKeys(legacyFramePlan(input, time, whole).layers)) {
        if (!key.startsWith('element:')) keys.add(key);
      }
    }
  }
  return keys;
}

for (const fps of [30, 60]) {
  describe(`the planner's steps at ${fps} fps`, () => {
    it('goes through each frame subframe by subframe as the plan made one call at a time reads', () => {
      let straddling = 0;
      let subframes = 0;
      for (let seed = 1; seed <= CASES; seed++) {
        const input = randomInput(seed * 17 + fps, fps);
        const planner = new FramePlanner(input);
        const changes = changeTimes(input);
        for (const index of framesToCheck(input, fps, random(seed))) {
          const whole = frameTime(index, fps);
          for (const blur of BLURS) {
            const { sink, calls } = recording();
            goThroughFrame(planner, fps, blur, index, sink);
            const times = subframeTimes(index, fps, blur);
            const expected: Call[] = [
              { kind: 'begin' },
              ...times.map((time): Call => ({
                kind: 'advance',
                step: legacyAdvance(legacyFramePlan(input, time, whole)),
                time,
              })),
              { kind: 'end' },
            ];
            same(calls, expected, `go through ${seed} ${index} blur ${blur.frames}`);
            subframes += times.length;
            // Frames whose subframes lie either side of a change of the clips shown.
            const first = times[0]!;
            const last = times[times.length - 1]!;
            if (times.length > 1 && changes.some((change) => change > first && change <= last)) {
              straddling++;
            }
          }
        }
      }
      expect(subframes).toBeGreaterThan(5000);
      // The subframes across a dip's middle (or a cut) are among those looked at.
      expect(straddling).toBeGreaterThan(20);
    });

    it('plans each subframe of a frame by the frame the subframe is of', () => {
      for (let seed = 1; seed <= CASES; seed++) {
        const input = randomInput(seed * 19 + fps, fps);
        const planner = new FramePlanner(input);
        for (const index of framesToCheck(input, fps, random(seed + 5))) {
          const whole = frameTime(index, fps);
          for (const blur of BLURS) {
            const { times, plans } = subframePlans(planner, fps, blur, index);
            same(times, subframeTimes(index, fps, blur), `times ${seed} ${index}`);
            same(
              plans,
              times.map((time) => legacyFramePlan(input, time, whole)),
              `plans ${seed} ${index} blur ${blur.frames}`,
            );
            for (const time of times) {
              same(
                planAtFrame(planner, time, whole),
                legacyFramePlan(input, time, whole),
                `plan at ${seed} ${index} ${time}`,
              );
            }
          }
        }
      }
    });

    it('gives the keys and the runs of the frames at its frame rate', () => {
      let runs = 0;
      for (let seed = 1; seed <= CASES; seed++) {
        const input = randomInput(seed * 23 + fps, fps);
        const planner = new FramePlanner(input);
        const keys = frameKeysOf(planner, fps);
        const own = new Map<number, string>();
        const keysOf = (frame: number): string => {
          let kept = own.get(frame);
          if (kept === undefined) {
            kept = [...legacyFrameKeys(input, frame, fps)].sort().join(',');
            own.set(frame, kept);
          }
          return kept;
        };
        for (const index of framesToCheck(input, fps, random(seed + 9))) {
          expect([...keys.keysAt(index)].sort().join(','), `keys ${seed} ${index}`).toBe(
            keysOf(index),
          );
          const floor = Math.max(0, index - 2000);
          const first = keys.runFrom(index, floor);
          expect(first).toBeGreaterThanOrEqual(floor);
          expect(first).toBeLessThanOrEqual(index);
          // A run of the same clips has the same keys in each of its frames.
          for (let frame = first; frame <= index; frame++) {
            expect(keysOf(frame), `${seed} frame ${frame} of the run to ${index}`).toBe(
              keysOf(index),
            );
          }
          runs += index - first;
        }
      }
      expect(runs).toBeGreaterThan(1000);
    });
  });
}
