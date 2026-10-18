/**
 * Spinners while the engine plays them: when they are turned (the rule
 * set's spinner model does the turning and counting), the scoring of their
 * rotations and result, and the RPM display.
 */

import type { ProcessedBeatmap, Spinner } from '../objects/types.ts';
import type { RuleSet, SpinnerModel } from '../rules/types.ts';
import type { Vec2 } from '../types.ts';
import type { Judge, MutableSpinnerState } from './judge.ts';
import type { GameEvent } from './types.ts';

/** Length of the window over which a spinner's RPM is averaged. */
export const SPINNER_RPM_WINDOW = 600;

const TWO_PI = Math.PI * 2;

export interface SpinnerRuntime {
  readonly spinner: Spinner;
  readonly model: SpinnerModel;
  readonly state: MutableSpinnerState;
  /** Next time on the update grid, `Infinity` when there is none. */
  nextUpdate: number;
  /** History of `totalRotation` for the RPM display, oldest first. */
  readonly history: { time: number; rotation: number }[];
}

function createRuntime(spinner: Spinner, model: SpinnerModel): SpinnerRuntime {
  return {
    spinner,
    model,
    state: {
      kind: 'spinner',
      result: null,
      judgedTime: null,
      requiredSpins: model.requiredSpins,
      angle: model.angle,
      totalRotation: model.totalRotation,
      spins: model.spins,
      progress: model.progress,
      cleared: model.cleared,
      rpm: 0,
    },
    nextUpdate: Number.POSITIVE_INFINITY,
    history: [],
  };
}

export class SpinnerPlay {
  /** Per object: the spinner's runtime, or null for other objects. */
  readonly runtimes: readonly (SpinnerRuntime | null)[];
  /** Spinners between their start and their end. */
  readonly active: SpinnerRuntime[] = [];
  private readonly judge: Judge;
  /** Interval of the evaluation grid; null when only frames are evaluation points. */
  private readonly gridInterval: number | null;

  constructor(
    beatmap: ProcessedBeatmap,
    rules: RuleSet,
    judge: Judge,
    gridInterval: number | null,
  ) {
    this.judge = judge;
    this.gridInterval = gridInterval;
    this.runtimes = beatmap.hitObjects.map((object) =>
      object.kind === 'spinner'
        ? createRuntime(object, rules.spinner.createModel(object, beatmap.difficulty))
        : null,
    );
  }

  /**
   * The spinner starts at `time`: the RPM history begins, and with a grid
   * interval the update grid. A spinner is turned at every frame and on
   * that grid, counted from its start (see `RuleSet.evaluation`).
   */
  start(spinner: SpinnerRuntime, cursor: Readonly<Vec2>, time: number): void {
    this.active.push(spinner);
    spinner.model.start(time, cursor);
    const firstUpdate =
      this.gridInterval === null ? Number.POSITIVE_INFINITY : time + this.gridInterval;
    spinner.nextUpdate =
      firstUpdate < spinner.spinner.endTime ? firstUpdate : Number.POSITIVE_INFINITY;
    spinner.history.push({ time, rotation: 0 });
  }

  /** Turns the spinner at the next time on the update grid. */
  turnOnGrid(spinner: SpinnerRuntime, held: boolean, events: GameEvent[]): void {
    const time = spinner.nextUpdate;
    spinner.nextUpdate += this.gridInterval!;
    if (spinner.nextUpdate >= spinner.spinner.endTime) {
      spinner.nextUpdate = Number.POSITIVE_INFINITY;
    }
    this.turn(spinner, time, held, events);
  }

  /** Turns every active spinner up to `time`. */
  turnAll(time: number, held: boolean, events: GameEvent[]): void {
    for (const spinner of this.active) {
      if (this.judge.ended) return;
      this.turn(spinner, time, held, events);
    }
  }

  /** A new cursor sample for every active spinner. */
  moveCursor(cursor: Readonly<Vec2>, held: boolean): void {
    for (const spinner of this.active) spinner.model.moveCursor(cursor, held);
  }

  /** Holding started or stopped at `time`. */
  setHeld(held: boolean, cursor: Readonly<Vec2>, time: number): void {
    for (const spinner of this.active) spinner.model.setHeld(held, cursor, time);
  }

  /** The spinner has ended: a last turn, then its result. */
  end(spinner: SpinnerRuntime, time: number, held: boolean, events: GameEvent[]): void {
    this.turn(spinner, time, held, events);
    if (this.judge.ended) return;
    this.active.splice(this.active.indexOf(spinner), 1);
    spinner.nextUpdate = Number.POSITIVE_INFINITY;
    spinner.state.rpm = 0;
    spinner.history.length = 0;
    this.judge.judgeObject(spinner.spinner, spinner.model.result(), time, events);
  }

  /** Updates the RPM display of every active spinner. */
  refreshRpms(now: number): void {
    for (const spinner of this.active) refreshRpm(spinner, now);
  }

  /**
   * Turns the spinner up to `time` (never past its end) and scores the
   * rotations it completes.
   */
  private turn(spinner: SpinnerRuntime, time: number, held: boolean, events: GameEvent[]): void {
    const { model, state } = spinner;
    const until = Math.min(time, spinner.spinner.endTime);
    const rotationBefore = model.totalRotation;
    const spins = model.turn(until, held);
    state.angle = model.angle;
    state.totalRotation = model.totalRotation;
    state.spins = model.spins;
    state.progress = model.progress;
    state.cleared = model.cleared;
    for (const spin of spins) {
      if (this.judge.ended) return;
      this.judge.judgeSpin(spinner.spinner, spin, state.requiredSpins, until, events);
    }
    if (model.totalRotation !== rotationBefore) {
      spinner.history.push({ time: until, rotation: model.totalRotation });
    }
  }
}

/** Updates the RPM display: the rotation over the last `SPINNER_RPM_WINDOW` ms up to `now`. */
function refreshRpm(spinner: SpinnerRuntime, now: number): void {
  const history = spinner.history;
  const cutoff = now - SPINNER_RPM_WINDOW;
  // Keep one entry at or before the cutoff as the baseline.
  while (history.length >= 2 && history[1]!.time <= cutoff) history.shift();
  const baseline = history[0]!;
  const span = now - Math.max(cutoff, baseline.time);
  const rotation = spinner.state.totalRotation - baseline.rotation;
  spinner.state.rpm = span > 0 ? (rotation / TWO_PI / span) * 60000 : 0;
}
