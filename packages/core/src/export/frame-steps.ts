/**
 * What a renderer asks of the frame planner for each frame, apart from drawing: going through a
 * frame without drawing it, the plans of a frame's subframes, and the keys a warm-up searches
 * with. They are here, and not in the renderer, so that the pairing of the planner with the
 * frame rate and the motion blur is tested without a graphics card.
 */

import type { FrameAdvance } from '../edit/plan/advance.ts';
import type { FramePlan } from '../edit/frame-plan.ts';
import type { FramePlanner } from '../edit/plan/planner.ts';
import { frameTime, subframeTimes } from './frame-clock.ts';
import type { MotionBlurSettings } from './job.ts';

/**
 * What the search for the first frame to go through knows of the frames: the keys of what a frame
 * draws that goes on from one frame to the next (a playback, by session), and where a run of
 * frames with the same keys begins.
 */
export interface FrameKeys {
  /** The keys of frame `frame`. */
  keysAt(frame: number): ReadonlySet<string>;
  /**
   * The first frame, `floor` or later, from which every frame up to `frame` has the keys `frame`
   * has: `frame` itself when that is not known to be more.
   */
  runFrom(frame: number, floor: number): number;
}

/** Where a frame's subframes are gone through without drawing (the compositor). */
export interface AdvanceSink {
  beginFrame(): void;
  /** One subframe, at video time `time`. */
  advanceFrame(step: FrameAdvance, time: number): void;
  endFrame(): void;
}

/** The keys of the frames of `planner`'s project at `fps`. */
export function frameKeysOf(planner: FramePlanner, fps: number): FrameKeys {
  const timeOfFrame = (frame: number): number => frameTime(frame, fps);
  return {
    keysAt: (frame) => planner.select(timeOfFrame(frame)).choice.keys,
    runFrom: (frame, floor) => planner.runFrom(frame, floor, timeOfFrame),
  };
}

/** Goes through frame `index`, subframe by subframe, drawing nothing. */
export function goThroughFrame(
  planner: FramePlanner,
  fps: number,
  blur: MotionBlurSettings,
  index: number,
  sink: AdvanceSink,
): void {
  const at = planner.select(frameTime(index, fps));
  sink.beginFrame();
  for (const time of subframeTimes(index, fps, blur)) {
    sink.advanceFrame(planner.advance(at, time), time);
  }
  sink.endFrame();
}

/** The plans of frame `index`'s subframes with the times they are drawn at. */
export function subframePlans(
  planner: FramePlanner,
  fps: number,
  blur: MotionBlurSettings,
  index: number,
): { times: number[]; plans: FramePlan[] } {
  const at = planner.select(frameTime(index, fps));
  const times = subframeTimes(index, fps, blur);
  return { times, plans: times.map((time) => planner.plan(at, time)) };
}

/** The plan of the frame at `whole` as drawn at `time` (a subframe's). */
export function planAtFrame(planner: FramePlanner, time: number, whole: number): FramePlan {
  return planner.plan(planner.select(whole), time);
}
