/**
 * Sliders while the engine plays them: their state, when they are tracked
 * (asked of the rule set's tracker at every evaluation point) and the
 * judging of their head, scoring points and result by the rule set's
 * slider rules.
 */

import { sliderBallPositionAt } from '../objects/slider.ts';
import type { ProcessedBeatmap, Slider } from '../objects/types.ts';
import { isHit } from '../rules/results.ts';
import type { BaseResult, HitResult } from '../rules/results.ts';
import type { RuleSet, SliderPointTiming, SliderRules, SliderTracker } from '../rules/types.ts';
import type { InputSource } from '../types.ts';
import type { Judge, MutableSliderState } from './judge.ts';
import type { PlayerInput } from './player.ts';
import { pointSequence } from './schedule.ts';
import type { GameEvent } from './types.ts';

export interface SliderRuntime {
  readonly slider: Slider;
  readonly state: MutableSliderState;
  readonly tracker: SliderTracker;
  readonly headIndex: number;
  readonly tailIndex: number;
  /** One entry per `slider.events`: its result, null until judged. */
  readonly results: (HitResult | null)[];
  /** One entry per `slider.events`; null for the head. */
  readonly timings: readonly (SliderPointTiming | null)[];
  /** Indices of the ticks, repeats and tail, in the order they are judged. */
  readonly order: readonly number[];
  /** Position in `order` before which every point is judged. */
  judgedInOrder: number;
  /** Points whose time came while the head was unjudged (`SliderPointTiming.afterHead`). */
  readonly waiting: number[];
  /** The click source of the click that judged the head. */
  headSource: InputSource | null;
  /** The timing result of the click or deadline that judged the head. */
  headTiming: BaseResult | null;
  /** When the current tracking began; null while not tracked. */
  trackingSince: number | null;
  /** The slider's end time has passed. */
  ended: boolean;
  /** The slider has its result. */
  finished: boolean;
  /** Next time on the tracking grid, `Infinity` when there is none. */
  nextCheck: number;
}

function createRuntime(slider: Slider, rules: SliderRules): SliderRuntime {
  const timings = slider.events.map((event) =>
    event.kind === 'head' ? null : rules.pointTiming(slider, event),
  );
  const order = slider.events
    .map((_event, index) => index)
    .filter((index) => timings[index] !== null)
    .sort(
      (a, b) =>
        timings[a]!.time - timings[b]!.time || pointSequence(slider, a) - pointSequence(slider, b),
    );
  return {
    slider,
    state: {
      kind: 'slider',
      result: null,
      judgedTime: null,
      points: slider.events.map(() => null),
      headJudgedTime: null,
      tracking: false,
    },
    tracker: rules.createTracker(slider),
    headIndex: slider.events.findIndex((event) => event.kind === 'head'),
    tailIndex: slider.events.findIndex((event) => event.kind === 'tail'),
    results: slider.events.map(() => null),
    timings,
    order,
    judgedInOrder: 0,
    waiting: [],
    headSource: null,
    headTiming: null,
    trackingSince: null,
    ended: false,
    finished: false,
    nextCheck: Number.POSITIVE_INFINITY,
  };
}

export class SliderPlay {
  /** Per object: the slider's runtime, or null for other objects. */
  readonly runtimes: readonly (SliderRuntime | null)[];
  /** Sliders between their start and their end. */
  readonly active: SliderRuntime[] = [];
  private readonly rules: SliderRules;
  private readonly judge: Judge;
  private readonly player: PlayerInput;
  private readonly radius: number;
  /** Interval of the evaluation grid; null when only frames are evaluation points. */
  private readonly gridInterval: number | null;

  constructor(
    beatmap: ProcessedBeatmap,
    rules: RuleSet,
    judge: Judge,
    player: PlayerInput,
    gridInterval: number | null,
  ) {
    this.rules = rules.slider;
    this.judge = judge;
    this.player = player;
    this.radius = beatmap.difficulty.radius;
    this.gridInterval = gridInterval;
    this.runtimes = beatmap.hitObjects.map((object) =>
      object.kind === 'slider' ? createRuntime(object, rules.slider) : null,
    );
  }

  /** When the slider's scoring point `eventIndex` is judged. */
  pointTime(slider: Slider, eventIndex: number): number {
    return this.runtimes[slider.index]!.timings[eventIndex]!.time;
  }

  isHeadPending(slider: SliderRuntime): boolean {
    return slider.results[slider.headIndex] === null;
  }

  /**
   * The slider starts at `time`. Tracking is evaluated at every frame and
   * every scoring point, and with a grid interval also on a grid counted
   * from the start (see `RuleSet.evaluation`), which begins one interval
   * after it.
   */
  start(slider: SliderRuntime, time: number, events: GameEvent[]): void {
    this.active.push(slider);
    const firstCheck =
      this.gridInterval === null ? Number.POSITIVE_INFINITY : time + this.gridInterval;
    slider.nextCheck = firstCheck < slider.slider.endTime ? firstCheck : Number.POSITIVE_INFINITY;
    this.evaluate(slider, time, events);
  }

  /** Evaluates the slider at the next time on the tracking grid. */
  checkOnGrid(slider: SliderRuntime, events: GameEvent[]): void {
    const time = slider.nextCheck;
    slider.nextCheck += this.gridInterval!;
    if (slider.nextCheck >= slider.slider.endTime) slider.nextCheck = Number.POSITIVE_INFINITY;
    this.evaluate(slider, time, events);
  }

  /** Evaluates every active slider at `time`. */
  evaluateAll(time: number, events: GameEvent[]): void {
    for (const slider of this.active) this.evaluate(slider, time, events);
  }

  /**
   * Decides whether the slider is tracked at `time` (within its lifetime),
   * and judges the points a tracked slider may hit early.
   */
  evaluate(slider: SliderRuntime, time: number, events: GameEvent[]): void {
    const tracking = slider.tracker.isTracking({
      time,
      frame: this.player.frame,
      cursor: this.player.cursor,
      keys: this.player.keys,
      pressed: this.player.pressed,
      heldBefore: this.player.heldBefore,
      tracking: slider.state.tracking,
      ball:
        this.rules.ballPosition?.(slider.slider, time) ?? sliderBallPositionAt(slider.slider, time),
      radius: this.radius,
    });
    this.setTracking(slider, tracking, time, events);
    if (tracking) this.judgeEarlyPoints(slider, time, events);
  }

  /**
   * The scoring point `eventIndex` is due at `time`. It is judged from the
   * tracking evaluated now, or from no tracking once the slider has ended
   * (a rule set may time a point after the end).
   */
  pointDue(slider: SliderRuntime, eventIndex: number, time: number, events: GameEvent[]): void {
    if (slider.results[eventIndex] !== null) return;
    if (slider.timings[eventIndex]!.afterHead && this.isHeadPending(slider)) {
      slider.waiting.push(eventIndex);
      return;
    }
    if (!slider.ended) this.evaluate(slider, time, events);
    if (slider.results[eventIndex] !== null || this.judge.ended) return;
    this.judgePoint(slider, eventIndex, this.pointResult(slider, eventIndex, time), time, events);
  }

  /**
   * The slider's end time has passed: points still due are judged first
   * (only possible when ends do not wait for frames but points do), then
   * the slider stops being tracked and gets its result (see
   * `SliderRules.headAfterEnd` for a head still unjudged).
   */
  end(slider: SliderRuntime, time: number, events: GameEvent[]): void {
    for (const eventIndex of slider.order) {
      if (this.judge.ended) return;
      const timing = slider.timings[eventIndex]!;
      if (slider.results[eventIndex] !== null || timing.time > time) continue;
      if (timing.afterHead && this.isHeadPending(slider)) continue;
      this.pointDue(slider, eventIndex, time, events);
    }
    if (this.judge.ended) return;
    slider.ended = true;
    slider.nextCheck = Number.POSITIVE_INFINITY;
    this.active.splice(this.active.indexOf(slider), 1);
    this.setTracking(slider, false, time, events);
    events.push({
      type: 'sliderEnd',
      time,
      objectIndex: slider.slider.index,
      tailHit: slider.state.points[slider.tailIndex] === true,
      position: slider.slider.stackedEndPosition,
    });
    // A head that can still be clicked postpones the slider's result, unless
    // the rules miss it (see `SliderRules.headAfterEnd`).
    if (!this.isHeadPending(slider) || this.rules.headAfterEnd === 'missed') {
      this.finish(slider, time, events);
    }
  }

  /** A click landed on the head with `source`. */
  headClicked(slider: SliderRuntime, source: InputSource, time: number): void {
    slider.tracker.headClicked?.(source, time);
  }

  /**
   * Judges the head from a click's or a deadline's timing result (`source`
   * is null for a deadline), then the points that waited for it, then the
   * slider when it has already ended.
   */
  judgeHead(
    slider: SliderRuntime,
    result: BaseResult,
    source: InputSource | null,
    time: number,
    events: GameEvent[],
  ): void {
    slider.state.headJudgedTime = time;
    if (source !== null) slider.headSource = source;
    slider.headTiming = result;
    slider.tracker.headJudged?.(source);
    this.judgePoint(slider, slider.headIndex, this.rules.headResult(result), time, events);
    if (slider.waiting.length > 0 && !this.judge.ended) this.judgeWaiting(slider, time, events);
    if (slider.ended && !slider.finished && !this.judge.ended) this.finish(slider, time, events);
  }

  /**
   * The slider ends at `time` after the player failed: its result from the
   * points judged so far (the head must be judged).
   */
  endAfterFail(slider: SliderRuntime, time: number, events: GameEvent[]): void {
    slider.ended = true;
    this.finish(slider, time, events);
  }

  /** Nothing is tracked any more (the player failed). */
  stopTracking(time: number, events: GameEvent[]): void {
    for (const slider of this.active) this.setTracking(slider, false, time, events);
  }

  private setTracking(
    slider: SliderRuntime,
    tracking: boolean,
    time: number,
    events: GameEvent[],
  ): void {
    if (slider.state.tracking === tracking) return;
    slider.state.tracking = tracking;
    slider.trackingSince = tracking ? time : null;
    events.push({ type: 'sliderTracking', time, objectIndex: slider.slider.index, tracking });
  }

  private pointResult(slider: SliderRuntime, eventIndex: number, time: number): HitResult {
    return this.rules.pointResult({
      slider: slider.slider,
      point: slider.slider.events[eventIndex]!,
      time,
      tracking: slider.state.tracking,
      trackingSince: slider.trackingSince,
      headResult: slider.results[slider.headIndex] ?? null,
    });
  }

  private judgePoint(
    slider: SliderRuntime,
    eventIndex: number,
    result: HitResult,
    time: number,
    events: GameEvent[],
  ): void {
    slider.results[eventIndex] = result;
    slider.state.points[eventIndex] = isHit(result);
    this.judge.judgeSliderPoint(slider.slider, eventIndex, result, time, events);
  }

  /** Points with an early window are hit as soon as a tracked slider reaches them in order. */
  private judgeEarlyPoints(slider: SliderRuntime, time: number, events: GameEvent[]): void {
    const { order } = slider;
    while (slider.judgedInOrder < order.length && !this.judge.ended) {
      const eventIndex = order[slider.judgedInOrder]!;
      if (slider.results[eventIndex] !== null) {
        slider.judgedInOrder++;
        continue;
      }
      const timing = slider.timings[eventIndex]!;
      if (timing.earlyFrom === undefined || timing.earlyFrom > time) return;
      if (timing.afterHead && this.isHeadPending(slider)) return;
      this.judgePoint(slider, eventIndex, this.pointResult(slider, eventIndex, time), time, events);
    }
  }

  private judgeWaiting(slider: SliderRuntime, time: number, events: GameEvent[]): void {
    const waiting = slider.waiting.splice(0);
    const results = this.rules.passedPointsResults?.({
      slider: slider.slider,
      points: waiting.map((eventIndex) => slider.slider.events[eventIndex]!),
      headResult: slider.results[slider.headIndex]!,
      time,
      cursor: this.player.cursor,
      radius: this.radius,
    });
    waiting.forEach((eventIndex, i) => {
      if (this.judge.ended) return;
      const result = results?.[i] ?? this.pointResult(slider, eventIndex, time);
      this.judgePoint(slider, eventIndex, result, time, events);
    });
  }

  /** Whether a click can still judge the slider's head. */
  isHeadClickable(slider: SliderRuntime): boolean {
    return this.isHeadPending(slider) && !(slider.ended && this.rules.headAfterEnd === 'missed');
  }

  private finish(slider: SliderRuntime, time: number, events: GameEvent[]): void {
    slider.finished = true;
    const result = this.rules.result({
      slider: slider.slider,
      results: slider.results,
      headSource: slider.headSource,
      headTiming: slider.headTiming,
    });
    this.judge.judgeObject(slider.slider, result, time, events);
  }
}
