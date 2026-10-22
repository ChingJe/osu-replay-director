/**
 * Fixes to Auto's inputs for how stable turns inputs into frames and
 * judges them: the spacing of the cursor samples in a spinner, and no frame
 * between the end of an almost zero-length slider and its late press.
 */

import type { GameInput } from '../game/types.ts';
import type { HitObject, ProcessedBeatmap } from '../objects/types.ts';
import { stableSliderTime } from '../rules/stable/times.ts';
import type { InputSource } from '../types.ts';
import type { AutoCursorStyle } from './auto-cursor.ts';
import { FRAME as NATURAL_FRAME } from './natural/frame.ts';
import { byTime } from './output.ts';
import type { Keyed } from './output.ts';
import type { StyleContext } from './style-context.ts';

/**
 * Least time (ms) between Auto's cursor samples during a spinner. Stable
 * measures how fast the cursor turns over 1000/60 ms whenever frames come
 * at least that often (in real time), so denser samples count as slower
 * spinning; at 20 ms it measures over the real interval.
 */
export const AUTO_SPINNER_FRAME_INTERVAL = 20;

/**
 * The least time between spinner samples in beatmap milliseconds. The
 * direct styles turn faster than the speed cap, which leaves room for
 * samples that come more often than every 20 real ms under DT. The natural
 * style turns at a human speed, so its samples stay at least one 60 fps
 * frame apart in real time (closer ones would count as slower spinning),
 * less a hundredth of a millisecond for the rounding of its sample grid.
 */
export function spinnerFrameInterval(context: StyleContext, style: AutoCursorStyle): number {
  const rate = context.clockRate > 0 ? context.clockRate : 1;
  return style === 'natural' ? NATURAL_FRAME * rate - GRID_ROUNDING : AUTO_SPINNER_FRAME_INTERVAL;
}

/** Room for the rounding of the natural style's sample grid (beatmap ms). */
const GRID_ROUNDING = 0.01;

/**
 * Drops the cursor samples inside each spinner that come less than
 * `minimum` ms after the last one kept, unless another object overlaps the
 * spinner (its samples are needed). Presses and releases stay. With
 * `keepEdges`, so do the samples within 1 ms after the spinner's start and
 * before its end (in whole ms): the first frame inside a spinner only notes
 * the cursor's angle and frames after the last one inside do not turn it,
 * so these waste the least of a short spinner.
 */
export function thinSpinnerMoves(
  inputs: GameInput[],
  beatmap: ProcessedBeatmap,
  minimum: number,
  keepEdges: boolean,
): GameInput[] {
  const objects = beatmap.hitObjects;
  const spinners = objects.filter(
    (spinner) =>
      spinner.kind === 'spinner' &&
      !objects.some(
        (other) =>
          other !== spinner && other.time <= spinner.endTime && other.endTime >= spinner.time,
      ),
  );
  if (spinners.length === 0) return inputs;
  const kept: GameInput[] = [];
  let spinnerIndex = 0;
  let lastKept = Number.NEGATIVE_INFINITY;
  for (const input of inputs) {
    while (spinnerIndex < spinners.length && spinners[spinnerIndex]!.endTime <= input.time) {
      spinnerIndex++;
    }
    const spinner = spinners[spinnerIndex];
    const inside = spinner !== undefined && input.time > spinner.time;
    if (input.type === 'move' && inside) {
      const edge =
        keepEdges &&
        (input.time <= Math.trunc(spinner.time) + 1 ||
          (input.time >= Math.trunc(spinner.endTime) - 1 &&
            input.time < Math.trunc(spinner.endTime)));
      if (!edge && input.time - lastKept < minimum) continue;
      // The frame at the start only notes the angle: the next one may follow
      // it closely (its turn is measured as slightly slow, but the spinner's
      // speed cannot rise faster than that so early).
      if (edge && input.time <= Math.trunc(spinner.time) + 1) {
        kept.push(input);
        continue;
      }
    }
    if (input.type === 'move') lastKept = input.time;
    kept.push(input);
  }
  return kept;
}

/**
 * Stable misses a slider's head once a frame comes at or after one
 * millisecond before the slider's end (rounded up) without the head hit. A
 * head pressed later than that (a slider of almost no length pressed on
 * time) must have no frame in between: the cursor samples there are
 * dropped and the releases there come half a millisecond before it (at the
 * press itself they would make a frame of their own, without the press),
 * but always after their own press, and before every gap overlapping
 * theirs. Changes `entries` in place and leaves them in no particular
 * order (the caller sorts them).
 */
export function clearBeforeLateHeads(entries: Keyed[], objects: readonly HitObject[]): void {
  const gaps: { from: number; to: number }[] = [];
  for (const { input, objectIndex } of entries) {
    if (input.type !== 'press') continue;
    const object = objects[objectIndex];
    if (object?.kind !== 'slider') continue;
    const from = stableSliderTime(object.endTime);
    if (input.time > from) gaps.push({ from, to: input.time });
  }
  if (gaps.length === 0) return;
  // Gaps of objects milliseconds apart can overlap: merged, a release moved
  // out of one is out of all of them. Gaps that only touch stay apart (the
  // press ending the earlier one may be the release's own press).
  gaps.sort((a, b) => a.from - b.from);
  const merged: { from: number; to: number }[] = [];
  for (const gap of gaps) {
    const last = merged[merged.length - 1];
    if (last && gap.from < last.to) last.to = Math.max(last.to, gap.to);
    else merged.push({ ...gap });
  }
  entries.sort(byTime);
  const lastPress = new Map<InputSource, number>();
  const kept: Keyed[] = [];
  let g = 0;
  for (const entry of entries) {
    const { input } = entry;
    while (g < merged.length && merged[g]!.to <= input.time) g++;
    const gap = merged[g] !== undefined && merged[g]!.from <= input.time ? merged[g] : undefined;
    if (input.type === 'press') lastPress.set(input.source, input.time);
    if (!gap || input.type === 'press') {
      kept.push(entry);
      continue;
    }
    if (input.type === 'move') continue;
    const pressed = lastPress.get(input.source) ?? -Infinity;
    // Half a millisecond before the gap, or halfway between the gap and
    // whichever is later of the press and the end of the gap before it, when
    // that is closer than half a millisecond. Before a gap that the one
    // before it touches, there is no room: the release goes before that one
    // instead. Left alone when its press is inside the gap.
    let k = g;
    let time: number | undefined;
    while (pressed < merged[k]!.from) {
      const from = merged[k]!.from;
      const free = Math.max(pressed, k > 0 ? merged[k - 1]!.to : -Infinity);
      if (free < from) {
        time = free < from - 0.5 ? from - 0.5 : (free + from) / 2;
        break;
      }
      k--;
    }
    kept.push(time === undefined ? entry : { ...entry, input: { ...input, time } });
  }
  entries.length = 0;
  entries.push(...kept);
}
