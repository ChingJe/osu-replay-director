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
import type {
  RecordedFrameJudging,
  RuleSet,
  SliderPointTiming,
  SliderRules,
  SliderTracker,
} from '../rules/types.ts';
import type { InputSource } from '../types.ts';
import type { ClickHit, Judge, MutableSliderState } from './judge.ts';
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
  /**
   * Points whose time came while the head was unjudged
   * (`SliderPointTiming.afterHead`), until they are judged.
   */
  readonly waiting: number[];
  /** The click source of the click that judged the head. */
  headSource: InputSource | null;
  /** The timing result of the click or deadline that judged the head. */
  headTiming: BaseResult | null;
  /**
   * Whether the slider is tracked, as the rules judge it. It may be
   * tracked before its start (`SliderRules.trackBeforeStart`, or a head hit
   * early); `state.tracking` (what is shown) follows it from the start on.
   */
  tracked: boolean;
  /** When the current tracking began; null while not tracked. */
  trackingSince: number | null;
  /** The slider's end time has passed. */
  ended: boolean;
  /** The slider has its result. */
  finished: boolean;
  /** Next time on the tracking grid, `Infinity` when there is none. */
  nextCheck: number;
  /**
   * The time of the slider's last update (its evaluations at one time are
   * one update), NaN before the first; whether it was tracked then, and at
   * the update before. Strict Tracking sees the tracking one update late
   * (see `SliderRules.missTailWhenTrackingLost`).
   */
  lastUpdate: number;
  trackedAtLastUpdate: boolean;
  trackedAtUpdateBefore: boolean;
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
    tracked: false,
    trackingSince: null,
    ended: false,
    finished: false,
    nextCheck: Number.POSITIVE_INFINITY,
    lastUpdate: Number.NaN,
    trackedAtLastUpdate: false,
    trackedAtUpdateBefore: false,
  };
}

export class SliderPlay {
  /** Per object: the slider's runtime, or null for other objects. */
  readonly runtimes: readonly (SliderRuntime | null)[];
  /** Sliders between their start and their end. */
  readonly active: SliderRuntime[] = [];
  /** Sliders whose head was clicked before they started, until they start. */
  private readonly clickedEarly: SliderRuntime[] = [];
  /**
   * With `SliderRules.trackBeforeStart`: every slider in time order, how
   * many of them have appeared, and those that have but not started yet.
   */
  private readonly byTime: readonly SliderRuntime[];
  private appearedCount = 0;
  private readonly appeared: SliderRuntime[] = [];
  /** How long before its time a slider appears. */
  private readonly preempt: number;
  private readonly rules: SliderRules;
  private readonly judge: Judge;
  private readonly player: PlayerInput;
  private readonly radius: number;
  /** Interval of the evaluation grid; null when only frames are evaluation points. */
  private readonly gridInterval: number | null;
  /** No frame follows (see `Game.endInput`). */
  private inputEnded = false;
  /** See `JudgementTiming.recordedFrames`; null when every frame judges. */
  private readonly recordedFrames: RecordedFrameJudging | null;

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
    this.preempt = beatmap.difficulty.preempt;
    this.gridInterval = gridInterval;
    this.recordedFrames = rules.timing.recordedFrames ?? null;
    this.runtimes = beatmap.hitObjects.map((object) =>
      object.kind === 'slider' ? createRuntime(object, rules.slider) : null,
    );
    this.byTime = this.runtimes
      .filter((runtime) => runtime !== null)
      .sort((a, b) => a.slider.time - b.slider.time);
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
    const early = this.clickedEarly.indexOf(slider);
    if (early >= 0) this.clickedEarly.splice(early, 1);
    const appeared = this.appeared.indexOf(slider);
    if (appeared >= 0) this.appeared.splice(appeared, 1);
    this.active.push(slider);
    this.showTracking(slider, time, events);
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

  /**
   * Evaluates every active slider at `time`, and with
   * `SliderRules.trackBeforeStart` the tracking of those that have appeared
   * and not started yet.
   */
  evaluateAll(time: number, events: GameEvent[]): void {
    if (this.rules.trackBeforeStart) this.trackBeforeStart(time, events);
    for (const slider of this.clickedEarly) {
      slider.tracker.frameBeforeStart?.(time, this.player.keysBeforeFrame);
    }
    // A slider that gets its result leaves `active`.
    for (const slider of [...this.active]) this.evaluate(slider, time, events);
  }

  /**
   * Decides whether the slider is tracked at `time` (within its lifetime),
   * judges the points that waited for the head (once it is judged) from
   * that, and the points a tracked slider may hit early.
   */
  evaluate(slider: SliderRuntime, time: number, events: GameEvent[]): void {
    if (
      this.rules.missTailWhenTrackingLost &&
      time !== slider.lastUpdate &&
      slider.trackedAtUpdateBefore &&
      !slider.trackedAtLastUpdate
    ) {
      // A new update: the tracking lost at the last one is seen now.
      this.trackingLost(slider, time, events);
    }
    const tracking = this.isTracking(slider, time);
    this.noteUpdate(slider, time, tracking);
    this.setTracking(slider, tracking, time, events);
    if (this.judgesNow()) {
      if (slider.waiting.length > 0 && !this.isHeadPending(slider)) {
        this.judgeWaiting(slider, time, events);
      }
      if (tracking) this.judgeEarlyPoints(slider, time, events);
    }
    this.finishIfDone(slider, time, events);
  }

  /** Asks the slider's tracker whether the slider is tracked at `time`. */
  private isTracking(slider: SliderRuntime, time: number): boolean {
    return slider.tracker.isTracking({
      time,
      frame: this.player.frame,
      cursor: this.player.cursor,
      keys: this.player.keys,
      pressed: this.player.pressed,
      previousKeys: this.player.keysBeforeFrame,
      heldBefore: this.player.heldBefore,
      tracking: slider.tracked,
      ball:
        this.rules.ballPosition?.(slider.slider, time) ?? sliderBallPositionAt(slider.slider, time),
      radius: this.radius,
    });
  }

  /** Keeps the tracking of the slider's last two updates (see `SliderRuntime.lastUpdate`). */
  private noteUpdate(slider: SliderRuntime, time: number, tracking: boolean): void {
    if (time !== slider.lastUpdate) {
      slider.trackedAtUpdateBefore = slider.trackedAtLastUpdate;
      slider.lastUpdate = time;
    }
    slider.trackedAtLastUpdate = tracking;
  }

  /**
   * The tracking of the sliders that have appeared by `time` and start
   * later: only whether they are tracked (the ball is at the head), as
   * nothing of theirs is judged before they start.
   */
  private trackBeforeStart(time: number, events: GameEvent[]): void {
    const { byTime } = this;
    while (
      this.appearedCount < byTime.length &&
      byTime[this.appearedCount]!.slider.time - this.preempt <= time
    ) {
      const slider = byTime[this.appearedCount++]!;
      if (slider.slider.time > time && !slider.finished) this.appeared.push(slider);
    }
    for (const slider of this.appeared) {
      if (slider.slider.time <= time || slider.finished) continue;
      const tracking = this.isTracking(slider, time);
      this.noteUpdate(slider, time, tracking);
      this.setTracking(slider, tracking, time, events);
    }
  }

  /**
   * Whether the current frame judges points (waiting or early ones): not an
   * update between recorded frames, when only those judge
   * (`JudgementTiming.recordedFrames`).
   */
  private judgesNow(): boolean {
    return this.recordedFrames === null || !this.player.betweenFrames;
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
   * the slider gets its result, unless its head or points that waited for
   * it are still to be judged (see `SliderRules.headAfterEnd`): it then
   * stays active and gets its result once they are.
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
    this.finishIfDone(slider, time, events);
  }

  /** A click landed on the head with `source`. */
  headClicked(slider: SliderRuntime, source: InputSource, time: number): void {
    slider.tracker.headClicked?.(source, time, this.player.keysBeforeFrame);
    const started = this.active.includes(slider) || slider.finished;
    if (!started && !this.clickedEarly.includes(slider)) this.clickedEarly.push(slider);
  }

  /**
   * Judges the head from a click's or a deadline's timing result (`source`
   * is null for a deadline), then the points that waited for it: those the
   * rules resolve at once (`SliderRules.passedPointsResults`), the others
   * at the slider's next evaluation (at once when no frame follows). Then
   * the slider, when it has ended and nothing is left to judge.
   * `hit` is the click that hit the head, when one did.
   */
  judgeHead(
    slider: SliderRuntime,
    result: BaseResult,
    source: InputSource | null,
    time: number,
    events: GameEvent[],
    hit?: ClickHit,
  ): void {
    slider.state.headJudgedTime = time;
    if (source !== null) slider.headSource = source;
    slider.headTiming = result;
    slider.tracker.headJudged?.(source);
    this.judgePoint(slider, slider.headIndex, this.rules.headResult(result), time, events, hit);
    if (this.judge.ended) return;
    this.resolvePassedPoints(slider, time, events);
    if (this.judge.ended) return;
    if (slider.waiting.length > 0 && this.inputEnded) this.evaluate(slider, time, events);
    else this.finishIfDone(slider, time, events);
  }

  /**
   * No frame follows (at `time`, the last frame's): points that waited for
   * a judged head are judged now, as no evaluation will come, and the
   * slider gets its result when it has ended. Later ones are judged when
   * they come due.
   */
  endInput(time: number, events: GameEvent[]): void {
    this.inputEnded = true;
    for (const slider of [...this.active]) {
      if (this.judge.ended) return;
      if (slider.waiting.length > 0 && !this.isHeadPending(slider)) {
        this.evaluate(slider, time, events);
      }
    }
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
    if (slider.tracked === tracking) return;
    slider.tracked = tracking;
    slider.trackingSince = tracking ? time : null;
    if (time >= slider.slider.time) this.showTracking(slider, time, events);
  }

  /**
   * Shows the slider's tracking at `time` when it changed: from its start
   * on, as nothing (follow circle, slide sound) shows it before.
   */
  private showTracking(slider: SliderRuntime, time: number, events: GameEvent[]): void {
    const { tracked } = slider;
    if (slider.state.tracking === tracked) return;
    slider.state.tracking = tracked;
    events.push({
      type: 'sliderTracking',
      time,
      objectIndex: slider.slider.index,
      tracking: tracked,
    });
  }

  /** The point's result from the slider's tracking now, or as untracked (`tracked` false). */
  private pointResult(
    slider: SliderRuntime,
    eventIndex: number,
    time: number,
    tracked = slider.tracked,
  ): HitResult {
    return this.rules.pointResult({
      slider: slider.slider,
      point: slider.slider.events[eventIndex]!,
      time,
      tracking: tracked,
      trackingSince: tracked ? slider.trackingSince : null,
      headResult: slider.results[slider.headIndex] ?? null,
    });
  }

  private judgePoint(
    slider: SliderRuntime,
    eventIndex: number,
    result: HitResult,
    time: number,
    events: GameEvent[],
    hit?: ClickHit,
  ): void {
    slider.results[eventIndex] = result;
    slider.state.points[eventIndex] = isHit(result);
    this.judge.judgeSliderPoint(slider.slider, eventIndex, result, time, events, hit);
  }

  /**
   * Points with an early window are hit as soon as a tracked slider reaches
   * them in order (a recorded frame from `RecordedFrameJudging.tolerance`
   * before).
   */
  private judgeEarlyPoints(slider: SliderRuntime, time: number, events: GameEvent[]): void {
    const { order } = slider;
    const reach = time + (this.recordedFrames?.tolerance ?? 0);
    while (slider.judgedInOrder < order.length && !this.judge.ended) {
      const eventIndex = order[slider.judgedInOrder]!;
      if (slider.results[eventIndex] !== null) {
        slider.judgedInOrder++;
        continue;
      }
      const timing = slider.timings[eventIndex]!;
      if (timing.earlyFrom === undefined || timing.earlyFrom > reach) return;
      if (timing.afterHead && this.isHeadPending(slider)) return;
      this.judgePoint(slider, eventIndex, this.pointResult(slider, eventIndex, time), time, events);
    }
  }

  /**
   * The head was just judged: the rules may judge at once the points that
   * waited for it, and those due by now that have not come up yet (a frame
   * judges its clicks before what is due), and set the tracking the next
   * evaluation starts from.
   */
  private resolvePassedPoints(slider: SliderRuntime, time: number, events: GameEvent[]): void {
    const resolve = this.rules.passedPointsResults;
    if (!resolve) return;
    const passed = slider.order.filter((eventIndex) => {
      const timing = slider.timings[eventIndex]!;
      return (
        slider.results[eventIndex] === null && timing.afterHead === true && timing.time <= time
      );
    });
    const resolution = resolve({
      slider: slider.slider,
      points: passed.map((eventIndex) => slider.slider.events[eventIndex]!),
      headResult: slider.results[slider.headIndex]!,
      time,
      cursor: this.player.cursor,
      radius: this.radius,
    });
    if (resolution === null) return;
    passed.forEach((eventIndex, i) => {
      const result = resolution.results[i];
      if (this.judge.ended || result === null || result === undefined) return;
      const waiting = slider.waiting.indexOf(eventIndex);
      if (waiting >= 0) slider.waiting.splice(waiting, 1);
      this.judgePoint(slider, eventIndex, result, time, events);
    });
    if (resolution.tracking !== undefined && !this.judge.ended) {
      const wasTracking = slider.tracked;
      this.setTracking(slider, resolution.tracking, time, events);
      if (wasTracking && !resolution.tracking) this.trackingLost(slider, time, events);
    }
  }

  /**
   * With `SliderRules.missTailWhenTrackingLost`, losing the slider (seen at
   * `time`, from its start on) misses its tail.
   */
  private trackingLost(slider: SliderRuntime, time: number, events: GameEvent[]): void {
    const { tailIndex } = slider;
    if (!this.rules.missTailWhenTrackingLost || time < slider.slider.time || slider.finished)
      return;
    if (tailIndex < 0 || slider.results[tailIndex] !== null || this.judge.ended) return;
    const waiting = slider.waiting.indexOf(tailIndex);
    if (waiting >= 0) slider.waiting.splice(waiting, 1);
    // Missed, also when the slider is tracked again by the time the loss is
    // seen (a late head may decide that in between).
    const missed = this.pointResult(slider, tailIndex, time, false);
    this.judgePoint(slider, tailIndex, missed, time, events);
  }

  /** Judges the points that waited for the head from the tracking evaluated now. */
  private judgeWaiting(slider: SliderRuntime, time: number, events: GameEvent[]): void {
    for (const eventIndex of slider.waiting.splice(0)) {
      if (this.judge.ended) return;
      this.judgePoint(slider, eventIndex, this.pointResult(slider, eventIndex, time), time, events);
    }
  }

  /** Whether a click can still judge the slider's head. */
  isHeadClickable(slider: SliderRuntime): boolean {
    return this.isHeadPending(slider) && !(slider.ended && this.rules.headAfterEnd === 'missed');
  }

  /**
   * Gives an ended slider its result once nothing is left to judge: its
   * head (unless the rules miss it at the end) and the points that waited
   * for it. It stops being active and tracked then.
   */
  private finishIfDone(slider: SliderRuntime, time: number, events: GameEvent[]): void {
    if (!slider.ended || slider.finished || this.judge.ended) return;
    if (this.isHeadPending(slider) && this.rules.headAfterEnd === 'clickable') return;
    if (slider.waiting.length > 0) return;
    const index = this.active.indexOf(slider);
    if (index >= 0) this.active.splice(index, 1);
    this.setTracking(slider, false, time, events);
    events.push({
      type: 'sliderEnd',
      time,
      objectIndex: slider.slider.index,
      tailHit: slider.state.points[slider.tailIndex] === true,
      position: slider.slider.stackedEndPosition,
    });
    this.finish(slider, time, events);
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
