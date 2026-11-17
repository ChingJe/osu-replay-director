/**
 * Turning judgements into score, health and events: every result the engine
 * decides goes through here, in order, and so do failing and finishing.
 */

import type { HitObject, ProcessedBeatmap, Slider, Spinner } from '../objects/types.ts';
import { isHit } from '../rules/results.ts';
import type { HitResult } from '../rules/results.ts';
import type {
  HealthProcessor,
  Judgement,
  RuleSet,
  ScoreProcessor,
  SpinnerSpin,
} from '../rules/types.ts';
import type { CircleState, GameEvent, SliderState, SpinnerState, TimingResult } from './types.ts';

/** A click that hit a circle or a slider head: its timing error and result. */
export interface ClickHit {
  readonly offset: number;
  readonly result: TimingResult;
}

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

export type MutableCircleState = Mutable<CircleState>;
export type MutableSliderState = Mutable<Omit<SliderState, 'points'>> & {
  points: (boolean | null)[];
};
export type MutableSpinnerState = Mutable<SpinnerState>;
export type MutableObjectState = MutableCircleState | MutableSliderState | MutableSpinnerState;

/**
 * The rule set's health processor, which the judge can also hold for good:
 * a play that fails as its replay records it fails with whatever health is
 * left, and the bar shows empty from then on, whatever is judged after; in a
 * play that goes on after failing the judgements no longer change health,
 * which goes on draining (`drainTo` is not held), as lazer's `HealthProcessor` does once failed.
 */
export class JudgedHealth implements HealthProcessor {
  private readonly processor: HealthProcessor;
  /** Empty for good: nothing changes it. */
  private emptied = false;
  /** Failed and going on: judgements no longer change it, drain does. */
  private gainsStopped = false;

  constructor(processor: HealthProcessor) {
    this.processor = processor;
  }

  get value(): number {
    return this.emptied ? 0 : this.processor.value;
  }

  apply(judgement: Judgement, time: number): boolean {
    return !this.emptied && !this.gainsStopped && this.processor.apply(judgement, time);
  }

  drainTo(time: number, notBefore: number): number | null {
    return this.emptied ? null : this.processor.drainTo(time, notBefore);
  }

  /** Empties the bar for good: later judgements and drain change nothing. */
  empty(): void {
    this.emptied = true;
  }

  /** From now on judgements change nothing, but health goes on draining. */
  stopGains(): void {
    this.gainsStopped = true;
  }
}

export class Judge {
  readonly scoreProcessor: ScoreProcessor;
  readonly healthProcessor: JudgedHealth;
  private readonly states: readonly MutableObjectState[];
  /** Runs when the player fails, before the `failed` event (to stop what is going on). */
  private readonly onFail: (time: number, events: GameEvent[]) => void;
  /** Runs when the player fails, after the `failed` event (see `RuleSet.failAnimation`). */
  private readonly afterFail: (time: number, events: GameEvent[]) => void;
  private judgedCount = 0;
  private hasFailed = false;
  /** The play failed, whether or not that ended it (lazer's rank F). */
  private hasMarkedFailed = false;
  private hasFinished = false;
  /**
   * The replay recorded a fail (`RuleSet.recordedFail`): the play never
   * completes, even when its last frame judges the last object; `endInput`
   * fails it at that frame instead.
   */
  private readonly recordedFail: boolean;
  /** See `RuleSet.failEndsPlay`. */
  private readonly failEndsPlay: boolean;

  constructor(
    rules: RuleSet,
    beatmap: ProcessedBeatmap,
    states: readonly MutableObjectState[],
    onFail: (time: number, events: GameEvent[]) => void,
    afterFail: (time: number, events: GameEvent[]) => void = () => {},
  ) {
    this.scoreProcessor = rules.createScoreProcessor(beatmap);
    this.healthProcessor = new JudgedHealth(rules.createHealthProcessor(beatmap));
    this.states = states;
    this.onFail = onFail;
    this.afterFail = afterFail;
    this.recordedFail = rules.recordedFail === true;
    this.failEndsPlay = rules.failEndsPlay;
  }

  get failed(): boolean {
    return this.hasFailed;
  }

  /** Marked failed: the play failed (its grade is F), also when it went on. */
  get markedFailed(): boolean {
    return this.hasMarkedFailed;
  }

  get finished(): boolean {
    return this.hasFinished;
  }

  /** After a fail or after the last judgement nothing changes any more. */
  get ended(): boolean {
    return this.hasFailed || this.hasFinished;
  }

  /** Every object has its result. */
  get allJudged(): boolean {
    return this.judgedCount === this.states.length;
  }

  /**
   * Gives a circle, a whole slider or a spinner its result; `hit` is the
   * click that hit a circle (see `JudgementEvent.hitOffset`).
   */
  judgeObject(
    object: HitObject,
    result: HitResult,
    time: number,
    events: GameEvent[],
    hit?: ClickHit,
  ): void {
    const state = this.states[object.index]!;
    state.result = result;
    state.judgedTime = time;

    const judgement: Judgement = { type: 'object', object, result };
    const { scoreGained, comboLost } = this.scoreProcessor.apply(judgement);
    events.push({
      type: 'judgement',
      time,
      objectIndex: object.index,
      objectKind: object.kind,
      result,
      position: object.kind === 'slider' ? object.stackedEndPosition : object.stackedPosition,
      scoreGained,
      combo: this.scoreProcessor.combo,
      ...(hit === undefined ? {} : { hitOffset: hit.offset, hitResult: hit.result }),
    });
    this.reportComboBreak(comboLost, time, events);
    this.applyHealth(judgement, time, events);
    this.judgedCount++;
    if (!this.ended && this.allJudged) this.complete(time, events);
  }

  /**
   * Scores a slider's head, tick, repeat or tail; `hit` is the click that
   * hit the head (see `SliderPointEvent.hitOffset`).
   */
  judgeSliderPoint(
    slider: Slider,
    eventIndex: number,
    result: HitResult,
    time: number,
    events: GameEvent[],
    hit?: ClickHit,
  ): void {
    const point = slider.events[eventIndex]!;
    const judgement: Judgement = { type: 'sliderPoint', slider, point, result };
    const { scoreGained, comboLost } = this.scoreProcessor.apply(judgement);
    events.push({
      type: 'sliderPoint',
      time,
      objectIndex: slider.index,
      eventIndex,
      kind: point.kind,
      hit: isHit(result),
      result,
      position: point.stackedPosition,
      scoreGained,
      combo: this.scoreProcessor.combo,
      ...(hit === undefined ? {} : { hitOffset: hit.offset, hitResult: hit.result }),
    });
    this.reportComboBreak(comboLost, time, events);
    this.applyHealth(judgement, time, events);
  }

  /** Scores a rotation a spinner completed. */
  judgeSpin(
    spinner: Spinner,
    spin: SpinnerSpin,
    requiredSpins: number,
    time: number,
    events: GameEvent[],
  ): void {
    const judgement: Judgement = {
      type: 'spinnerSpin',
      spinner,
      spins: spin.spins,
      bonus: spin.bonus,
      result: spin.result,
    };
    const { scoreGained } = this.scoreProcessor.apply(judgement);
    events.push({
      type: 'spinnerSpin',
      time,
      objectIndex: spinner.index,
      spins: spin.spins,
      requiredSpins,
      cleared: spin.cleared,
      bonus: spin.bonus,
      bonusScore: spin.bonusScore,
      bonusMax: spin.bonusMax,
      scoreGained,
    });
    this.applyHealth(judgement, time, events);
  }

  fail(time: number, events: GameEvent[]): void {
    this.hasMarkedFailed = true;
    if (!this.failEndsPlay) {
      // The play only gets marked, once (the held health no longer fails), and goes on.
      this.healthProcessor.stopGains();
      events.push({ type: 'markedFailed', time });
      return;
    }
    this.hasFailed = true;
    this.onFail(time, events);
    events.push({ type: 'failed', time });
    this.afterFail(time, events);
  }

  /**
   * No frame follows; `time` is the last frame's. A play whose replay
   * recorded a fail fails there, with its bar emptied, unless it already
   * ended. Before any frame (`time` not finite) there is no frame to fail at.
   */
  endInput(time: number, events: GameEvent[]): void {
    if (!this.recordedFail || this.ended || !Number.isFinite(time)) return;
    this.healthProcessor.empty();
    this.fail(time, events);
  }

  /** Every object was judged; nothing happens when the replay recorded a fail. */
  complete(time: number, events: GameEvent[]): void {
    if (this.recordedFail) return;
    this.hasFinished = true;
    events.push({ type: 'completed', time });
  }

  /** Reports the combo a judgement broke; nothing when there was none to lose. */
  private reportComboBreak(lost: number, time: number, events: GameEvent[]): void {
    if (lost > 0) events.push({ type: 'comboBreak', time, combo: lost });
  }

  private applyHealth(judgement: Judgement, time: number, events: GameEvent[]): void {
    if (this.healthProcessor.apply(judgement, time) && !this.ended) this.fail(time, events);
  }
}
