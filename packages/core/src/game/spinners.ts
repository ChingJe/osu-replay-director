/**
 * Spinners while the engine plays them: when they are turned (the rule
 * set's spinner model does the turning and counting), the scoring of their
 * rotations and result, and the RPM display.
 */

import type { ProcessedBeatmap, Spinner } from '../objects/types.ts';
import type { RuleSet, SpinnerModel, SpinnerSample, SpinnerSpin } from '../rules/types.ts';
import type { Vec2 } from '../types.ts';
import type { Judge, MutableSpinnerState } from './judge.ts';
import type { PlayerInput } from './player.ts';
import type { GameEvent } from './types.ts';

/**
 * Length of the window over which a spinner's RPM is averaged: osu!lazer's
 * `SpinnerSpmCalculator.spm_count_duration` (Copyright (c) ppy Pty Ltd, MIT
 * Licence; see THIRD_PARTY_NOTICES.md), which reproduces stable's counter.
 */
export const SPINNER_RPM_WINDOW = 595;

const TWO_PI = Math.PI * 2;

export interface SpinnerRuntime {
  readonly spinner: Spinner;
  readonly model: SpinnerModel;
  readonly state: MutableSpinnerState;
  /** Next time on the update grid, `Infinity` when there is none. */
  nextUpdate: number;
  /**
   * History of `totalRotation` for the RPM display, oldest first. It starts
   * when the spinner appears, so that the first window is mostly the
   * stillness before the spinner starts, as in lazer.
   */
  readonly history: { time: number; rotation: number }[];
  /** The last sample given to the model. */
  last: SpinnerSample | null;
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
    last: null,
  };
}

export class SpinnerPlay {
  /** Per object: the spinner's runtime, or null for other objects. */
  readonly runtimes: readonly (SpinnerRuntime | null)[];
  /** Spinners between their start and their end. */
  readonly active: SpinnerRuntime[] = [];
  private readonly judge: Judge;
  private readonly player: PlayerInput;
  /** How long before its start a spinner appears. */
  private readonly preempt: number;
  /** Interval of the evaluation grid; null when only frames are evaluation points. */
  private readonly gridInterval: number | null;

  constructor(
    beatmap: ProcessedBeatmap,
    rules: RuleSet,
    judge: Judge,
    player: PlayerInput,
    gridInterval: number | null,
  ) {
    this.judge = judge;
    this.player = player;
    this.preempt = beatmap.difficulty.preempt;
    this.gridInterval = gridInterval;
    this.runtimes = beatmap.hitObjects.map((object) =>
      object.kind === 'spinner'
        ? createRuntime(object, rules.spinner.createModel(object, beatmap.difficulty))
        : null,
    );
  }

  /**
   * The spinner starts at `time`: the RPM history (begun when it appeared,
   * with no rotation), and with a grid interval the update grid. A spinner is updated at every frame and on
   * that grid, counted from its start (see `RuleSet.evaluation`).
   */
  start(
    spinner: SpinnerRuntime,
    cursor: Readonly<Vec2>,
    held: boolean,
    time: number,
    events: GameEvent[],
  ): void {
    this.active.push(spinner);
    const sample = {
      time,
      cursor: { x: cursor.x, y: cursor.y },
      held,
      ...(this.player.frameTime === time ? this.frameFields() : {}),
    };
    spinner.last = sample;
    const firstUpdate =
      this.gridInterval === null ? Number.POSITIVE_INFINITY : time + this.gridInterval;
    spinner.nextUpdate =
      firstUpdate < spinner.spinner.endTime ? firstUpdate : Number.POSITIVE_INFINITY;
    spinner.history.push(
      { time: time - this.preempt, rotation: 0 },
      { time, rotation: spinner.model.totalRotation },
    );
    this.record(spinner, spinner.model.start(sample), time, events);
  }

  /** Updates the spinner at the next time on the update grid, with the cursor and keys unchanged. */
  updateOnGrid(spinner: SpinnerRuntime, events: GameEvent[]): void {
    const time = spinner.nextUpdate;
    spinner.nextUpdate += this.gridInterval!;
    if (spinner.nextUpdate >= spinner.spinner.endTime) {
      spinner.nextUpdate = Number.POSITIVE_INFINITY;
    }
    this.update(spinner, time, spinner.last!.cursor, spinner.last!.held, false, events);
  }

  /**
   * Every active spinner sees the cursor at `cursor` and holding `held`
   * from `time` on. A spinner whose end comes before `time` is left alone:
   * its end gives it its last update.
   */
  updateAll(time: number, cursor: Readonly<Vec2>, held: boolean, events: GameEvent[]): void {
    for (const spinner of this.active) {
      if (this.judge.ended) return;
      if (time > spinner.spinner.endTime) continue;
      this.update(spinner, time, cursor, held, true, events);
    }
  }

  /**
   * The spinner has ended (judged at `time`, which may be a later frame): a
   * last update at its end time with the last cursor and keys it saw, then
   * its result.
   */
  end(spinner: SpinnerRuntime, time: number, events: GameEvent[]): void {
    const { cursor, held } = spinner.last!;
    this.update(spinner, Math.min(time, spinner.spinner.endTime), cursor, held, false, events);
    if (this.judge.ended) return;
    this.active.splice(this.active.indexOf(spinner), 1);
    spinner.nextUpdate = Number.POSITIVE_INFINITY;
    // The counter keeps its last value while the spinner fades out, as in lazer and stable.
    spinner.history.length = 0;
    this.judge.judgeObject(spinner.spinner, spinner.model.result(), time, events);
  }

  /** What a sample that is a frame carries in addition. */
  private frameFields(): { previousFrameTime: number | null; previousCursor: Readonly<Vec2> } {
    const { x, y } = this.player.previousCursor;
    return { previousFrameTime: this.player.previousFrameTime, previousCursor: { x, y } };
  }

  /** Updates the RPM display of every active spinner. */
  refreshRpms(now: number): void {
    for (const spinner of this.active) refreshRpm(spinner, now);
  }

  /** Gives the model a sample and scores the rotations it completes. */
  private update(
    spinner: SpinnerRuntime,
    time: number,
    cursor: Readonly<Vec2>,
    held: boolean,
    frame: boolean,
    events: GameEvent[],
  ): void {
    const sample = {
      time,
      cursor: { x: cursor.x, y: cursor.y },
      held,
      ...(frame ? this.frameFields() : {}),
    };
    spinner.last = sample;
    this.record(spinner, spinner.model.update(sample), time, events);
  }

  /** Takes the model's state after a sample and scores the rotations it completed. */
  private record(
    spinner: SpinnerRuntime,
    spins: readonly SpinnerSpin[],
    time: number,
    events: GameEvent[],
  ): void {
    const { model, state } = spinner;
    const rotationBefore = state.totalRotation;
    state.angle = model.angle;
    state.totalRotation = model.totalRotation;
    state.spins = model.spins;
    state.progress = model.progress;
    state.cleared = model.cleared;
    for (const spin of spins) {
      if (this.judge.ended) return;
      this.judge.judgeSpin(spinner.spinner, spin, state.requiredSpins, time, events);
    }
    if (model.totalRotation !== rotationBefore) {
      spinner.history.push({ time, rotation: model.totalRotation });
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
