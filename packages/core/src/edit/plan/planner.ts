/**
 * The frame plans of one project (`PlanInput`) for a caller that asks for many frames, and for
 * the subframes of each: the clips a frame shows are chosen once for it (`select`), and for the
 * frames of a run between two boundaries (`boundaries`) not even that. What comes out is what
 * `framePlanAt` gives for the same frame and time; this is only quicker.
 */

import { frameTime } from '../../export/frame-clock.ts';
import type { FramePlan, PlanInput } from '../frame-plan.ts';
import { advanceAt, advanceTemplate } from './advance.ts';
import type { AdvanceTemplate, FrameAdvance } from './advance.ts';
import { planOfSelection } from './build.ts';
import { boundaries, selectFrame, windowsCache } from './select.ts';
import type { FrameSelection } from './select.ts';

/**
 * A frame closer than this to a boundary (ms) is chosen for by itself, not as one of the run: a
 * comparison against a boundary computed another way (a window's middle, as a fraction) may fall
 * a rounding error away from it.
 */
const EDGE_MS = 1e-3;

/** The choice of clips for a frame and what is worked out from it once. */
export class FrameChoice {
  readonly picks: FrameSelection;
  readonly #input: Readonly<PlanInput>;
  #template: AdvanceTemplate | null = null;

  constructor(input: Readonly<PlanInput>, picks: FrameSelection) {
    this.#input = input;
    this.picks = picks;
  }

  /** What going through the frame needs of the replay. */
  get template(): AdvanceTemplate {
    this.#template ??= advanceTemplate(this.#input.timeline, this.picks);
    return this.#template;
  }

  /** The keys of what the frame draws that goes on from one frame to the next. */
  get keys(): ReadonlySet<string> {
    return this.template.keys;
  }
}

export class FramePlanner {
  readonly #input: Readonly<PlanInput>;
  readonly #windowsOf: ReturnType<typeof windowsCache>;
  #boundaries: number[] | null = null;
  /** The choice of the frames of each run between two boundaries, by the run's number. */
  readonly #runs = new Map<number, FrameChoice>();

  constructor(input: Readonly<PlanInput>) {
    this.#input = input;
    this.#windowsOf = windowsCache(input);
  }

  get #edges(): number[] {
    this.#boundaries ??= boundaries(this.#input, this.#windowsOf);
    return this.#boundaries;
  }

  /** How many boundaries are at or before `time`: the number of the run the time is in. */
  #runAt(time: number): number {
    const edges = this.#edges;
    let low = 0;
    let high = edges.length;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if (edges[middle]! <= time) low = middle + 1;
      else high = middle;
    }
    return low;
  }

  /** The run of frames `frameTime` is in when it is clear of the boundaries around it, else null. */
  #ordinaryRun(frameTime: number): number | null {
    const edges = this.#edges;
    const run = this.#runAt(frameTime);
    if (run > 0 && frameTime - edges[run - 1]! <= EDGE_MS) return null;
    if (run < edges.length && edges[run]! - frameTime <= EDGE_MS) return null;
    return run;
  }

  /** The choice of clips for the frame at `frameTime`; the same one for the frames of a run. */
  select(frameTime: number): FrameChoice {
    const run = this.#ordinaryRun(frameTime);
    if (run === null) return new FrameChoice(this.#input, this.#choose(frameTime));
    let choice = this.#runs.get(run);
    if (choice === undefined) {
      choice = new FrameChoice(this.#input, this.#choose(frameTime));
      this.#runs.set(run, choice);
    }
    return choice;
  }

  #choose(frameTime: number): FrameSelection {
    return selectFrame(this.#input, this.#windowsOf, frameTime);
  }

  /**
   * The first frame, `floor` or later, from which every frame up to frame `frame` (at `fps`) has
   * the same choice of clips as it, so reads the same playbacks and draws the same plays;
   * `frame` itself when it is not clear of the boundaries around it.
   */
  runFrom(frame: number, floor: number, fps: number): number {
    const run = this.#ordinaryRun(frameTime(frame, fps));
    if (run === null) return frame;
    if (run === 0) return Math.min(frame, Math.max(0, floor));
    // The frames after this time are in the run; an estimate from the time, then corrected by
    // the frames' own times.
    const after = this.#edges[run - 1]! + EDGE_MS;
    let first = Math.min(frame, Math.max(floor, Math.ceil((after * fps) / 1000)));
    while (first < frame && !(frameTime(first, fps) > after)) first++;
    while (first > floor && frameTime(first - 1, fps) > after) first--;
    return first;
  }

  /** The plan of the frame `choice` is for, as drawn at `time` (a subframe's). */
  plan(choice: FrameChoice, time: number, frameTime: number): FramePlan {
    return planOfSelection(this.#input, choice.picks, time, frameTime);
  }

  /** What going through the frame `choice` is for needs of the replay at `time` (a subframe's). */
  advance(choice: FrameChoice, time: number): FrameAdvance {
    return advanceAt(choice.template, time);
  }
}
