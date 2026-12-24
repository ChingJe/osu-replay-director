/**
 * The frame plans of one project (`PlanInput`) for a caller that asks for many frames, and for
 * the subframes of each: the clips a frame shows are chosen once for it (`select`), and for the
 * frames of a run between two boundaries (`boundaries`) not even that. What comes out is what
 * `framePlanAt` gives for the same frame and time; this is only quicker.
 */

import type { FramePlan, PlanInput } from '../frame-plan.ts';
import { finalFromOf } from '../replay.ts';
import { advanceAt, advanceTemplate } from './advance.ts';
import type { AdvanceTemplate, FrameAdvance } from './advance.ts';
import { planOfSelection } from './build.ts';
import { boundaries, selectFrame, windowsCache } from './select.ts';
import type { FrameSelection } from './select.ts';
import { partitionPoint } from '../../math.ts';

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
    const { timeline, facts } = this.#input;
    this.#template ??= advanceTemplate(
      timeline,
      this.picks,
      finalFromOf(facts, timeline.playExtent),
    );
    return this.#template;
  }

  /** The keys of what the frame draws that goes on from one frame to the next. */
  get keys(): ReadonlySet<string> {
    return this.template.keys;
  }
}

/**
 * A frame's choice of clips with the time of the frame it was asked for: a run shares one choice
 * between frames, and what is drawn of it (`plan`, `advance`) needs the frame's own time.
 */
export interface FrameAt {
  readonly choice: FrameChoice;
  /** The time of the frame, ms. */
  readonly frameTime: number;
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
    return partitionPoint(edges.length, (index) => edges[index]! <= time);
  }

  /** The run `frameTime` is in when it is clear of the boundaries around it, else null. */
  #ordinaryRun(frameTime: number): number | null {
    const edges = this.#edges;
    const run = this.#runAt(frameTime);
    if (run > 0 && frameTime - edges[run - 1]! <= EDGE_MS) return null;
    if (run < edges.length && edges[run]! - frameTime <= EDGE_MS) return null;
    return run;
  }

  /**
   * The choice of clips for the frame at `frameTime` (the same one for the frames of a run), with
   * that time, so that what is drawn of it cannot be asked at another frame's.
   */
  select(frameTime: number): FrameAt {
    const run = this.#ordinaryRun(frameTime);
    if (run === null)
      return { choice: new FrameChoice(this.#input, this.#choose(frameTime)), frameTime };
    let choice = this.#runs.get(run);
    if (choice === undefined) {
      choice = new FrameChoice(this.#input, this.#choose(frameTime));
      this.#runs.set(run, choice);
    }
    return { choice, frameTime };
  }

  #choose(frameTime: number): FrameSelection {
    return selectFrame(this.#input, this.#windowsOf, frameTime);
  }

  /**
   * The first frame, `floor` or later, from which every frame up to frame `frame` has the same
   * choice of clips as it, so reads the same playbacks and draws the same plays; `frame` itself
   * when it is not clear of the boundaries around it. `timeOfFrame` is the time of a frame, ms.
   */
  runFrom(frame: number, floor: number, timeOfFrame: (frame: number) => number): number {
    const run = this.#ordinaryRun(timeOfFrame(frame));
    if (run === null) return frame;
    if (run === 0) return Math.min(frame, Math.max(0, floor));
    // The frames after this time are in the run; an estimate from the time, then corrected by
    // the frames' own times.
    const after = this.#edges[run - 1]! + EDGE_MS;
    // The estimate is the first frame after `after` if the frames are evenly spaced from time 0.
    const estimate = Math.ceil((after * frame) / timeOfFrame(frame));
    let first = Math.min(frame, Math.max(floor, Number.isFinite(estimate) ? estimate : floor));
    while (first < frame && !(timeOfFrame(first) > after)) first++;
    while (first > floor && timeOfFrame(first - 1) > after) first--;
    return first;
  }

  /** The plan of the frame `at`, as drawn at `time` (a subframe's). */
  plan(at: FrameAt, time: number): FramePlan {
    return planOfSelection(this.#input, at.choice.picks, time, at.frameTime);
  }

  /** What going through the frame `at` needs of the replay at `time` (a subframe's). */
  advance(at: FrameAt, time: number): FrameAdvance {
    return advanceAt(at.choice.template, time);
  }
}
