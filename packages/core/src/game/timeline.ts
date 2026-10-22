/**
 * The engine's clock and everything that happens by itself: scheduled
 * things (deadlines, slider and spinner starts, scoring points and ends),
 * the evaluation grid, and health drain, in time order.
 *
 * What the rules judge at their own time runs as the clock passes it. What
 * they judge at frames (`JudgementTiming`) waits for the next frame, which
 * runs it with `runFrameDue`, until `endInput` says no frame follows.
 */

import type { ProcessedBeatmap } from '../objects/types.ts';
import type { RecordedFrameJudging, RuleSet } from '../rules/types.ts';
import type { Judge, MutableObjectState } from './judge.ts';
import type { PlayerInput } from './player.ts';
import { buildSchedule, compareScheduled } from './schedule.ts';
import type { Scheduled, ScheduledAction } from './schedule.ts';
import type { SliderPlay, SliderRuntime } from './sliders.ts';
import type { SpinnerPlay, SpinnerRuntime } from './spinners.ts';
import type { GameEvent } from './types.ts';

/** What judges something, and so waits for a recorded frame (see `RecordedFrameJudging`). */
const JUDGED_AT_RECORDED_FRAMES: ReadonlySet<ScheduledAction> = new Set([
  'circleDeadline',
  'headDeadline',
  'sliderPoint',
  'sliderEnd',
]);

export class Timeline {
  private readonly beatmap: ProcessedBeatmap;
  private readonly states: readonly MutableObjectState[];
  private readonly judge: Judge;
  private readonly sliders: SliderPlay;
  private readonly spinners: SpinnerPlay;
  private readonly player: PlayerInput;
  private readonly maxPointsPerFrame: number;
  private readonly recordedFrames: RecordedFrameJudging | null;
  private clock = Number.NEGATIVE_INFINITY;
  /** Scheduled things that happen at their own time, in order. */
  private timed: Scheduled[];
  private timedPointer = 0;
  /** Scheduled things that wait for a frame, in order. */
  private framed: Scheduled[];
  private framedPointer = 0;
  /**
   * Things a frame took but left for a later one (`JudgementTiming.maxPointsPerFrame`,
   * or waiting for a recorded frame: `JudgementTiming.recordedFrames`).
   */
  private deferred: Scheduled[] = [];

  constructor(
    beatmap: ProcessedBeatmap,
    rules: RuleSet,
    missAfter: number,
    states: readonly MutableObjectState[],
    judge: Judge,
    sliders: SliderPlay,
    spinners: SpinnerPlay,
    player: PlayerInput,
  ) {
    this.beatmap = beatmap;
    this.states = states;
    this.judge = judge;
    this.sliders = sliders;
    this.spinners = spinners;
    this.player = player;
    this.maxPointsPerFrame = rules.timing.maxPointsPerFrame;
    this.recordedFrames = rules.timing.recordedFrames ?? null;
    const schedule = buildSchedule(
      beatmap,
      missAfter,
      (slider, eventIndex) => sliders.pointTime(slider, eventIndex),
      (slider) => rules.slider.endTime?.(slider) ?? slider.endTime,
    );
    this.timed = schedule.filter((item) => rules.timing[item.group] === 'atTime');
    this.framed = schedule.filter((item) => rules.timing[item.group] === 'atNextFrame');
  }

  /** Time processed up to. */
  get time(): number {
    return this.clock;
  }

  /** Moves the clock without processing anything (skipping the intro). */
  jumpTo(time: number): void {
    this.clock = time;
  }

  /**
   * No frame follows: from now on everything happens at its own time, and
   * what is overdue happens at the next processing, at the clock's time.
   * Returns false when nothing waited for a frame (nothing changes).
   */
  endInput(): boolean {
    if (this.framed.length === 0 && this.deferred.length === 0) return false;
    const rest = [
      ...this.deferred,
      ...this.framed.slice(this.framedPointer),
      ...this.timed.slice(this.timedPointer),
    ];
    this.timed = rest.sort(compareScheduled);
    this.timedPointer = 0;
    this.framed = [];
    this.framedPointer = 0;
    this.deferred = [];
    return true;
  }

  /**
   * Runs everything that happens at its own time up to `target`, in time
   * order: including what is scheduled at `target` itself when `inclusive`,
   * otherwise only what comes before (the clock and drain still reach
   * `target`).
   */
  processUntil(target: number, events: GameEvent[], inclusive = true): void {
    const judge = this.judge;
    if (judge.allJudged) {
      // Only reachable for a beatmap without objects.
      this.clock = target;
      judge.complete(target, events);
      return;
    }

    while (!judge.ended) {
      const scheduled = this.timed[this.timedPointer];
      let nextTime = scheduled ? scheduled.time : Number.POSITIVE_INFINITY;
      let check: SliderRuntime | null = null;
      let update: SpinnerRuntime | null = null;
      for (const slider of this.sliders.active) {
        if (slider.nextCheck < nextTime) {
          nextTime = slider.nextCheck;
          check = slider;
        }
      }
      for (const spinner of this.spinners.active) {
        if (spinner.nextUpdate < nextTime) {
          nextTime = spinner.nextUpdate;
          update = spinner;
        }
      }
      if (nextTime > target || (!inclusive && nextTime === target)) break;
      if (!this.drainUntil(nextTime, events)) return;

      if (update) {
        this.spinners.updateOnGrid(update, events);
      } else if (check) {
        this.sliders.checkOnGrid(check, events);
      } else {
        this.timedPointer++;
        // Overdue things (after `endInput`) happen now.
        this.run(scheduled!, Math.max(scheduled!.time, this.clock), events);
      }
    }
    if (!judge.ended) this.drainUntil(target, events);
  }

  /**
   * A frame at `now` (the clock is there): runs what waits for frames and
   * is due, in order, judging at most `maxPointsPerFrame` scoring points of
   * a slider; the rest of that slider waits for the next frame. With
   * `JudgementTiming.recordedFrames`, what judges waits for a recorded
   * frame; a recorded frame runs everything from `tolerance` before it is
   * due, and an update between recorded frames runs the rest once due.
   */
  runFrameDue(now: number, events: GameEvent[]): void {
    if (this.framed.length === 0 && this.deferred.length === 0) return;
    const recorded = this.recordedFrames;
    const between = recorded !== null && this.player.betweenFrames;
    const reach = recorded !== null && !between ? now + recorded.tolerance : now;
    const due = this.deferred;
    this.deferred = [];
    while (
      this.framedPointer < this.framed.length &&
      this.framed[this.framedPointer]!.time <= reach
    ) {
      due.push(this.framed[this.framedPointer++]!);
    }
    const judgedPoints = new Map<number, number>();
    const postponed = new Set<number>();
    for (const item of due) {
      if (this.judge.ended) return;
      // Everything taken runs in time order: a recorded frame also runs what
      // does not judge (a start, a spinner's end) up to `tolerance` early, so
      // that it does not come after what judges at that frame.
      if (between && JUDGED_AT_RECORDED_FRAMES.has(item.action)) {
        this.deferred.push(item);
        continue;
      }
      if (item.action === 'sliderPoint' || item.action === 'sliderEnd') {
        const index = item.objectIndex;
        if (postponed.has(index)) {
          this.deferred.push(item);
          continue;
        }
        if (item.action === 'sliderPoint' && this.isUnjudgedPoint(item)) {
          const count = judgedPoints.get(index) ?? 0;
          if (count >= this.maxPointsPerFrame) {
            postponed.add(index);
            this.deferred.push(item);
            continue;
          }
          judgedPoints.set(index, count + 1);
        }
      }
      this.run(item, now, events);
    }
  }

  private isUnjudgedPoint(item: Scheduled): boolean {
    return this.sliders.runtimes[item.objectIndex]!.results[item.eventIndex] === null;
  }

  /**
   * Applies passive drain from the current time to `time` and moves the clock
   * there. Returns false when the player failed on the way (the clock then
   * stops at the moment of failure).
   */
  private drainUntil(time: number, events: GameEvent[]): boolean {
    if (time <= this.clock) return true;
    const failTime = this.judge.healthProcessor.drainTo(time, this.clock);
    if (failTime !== null) {
      this.clock = failTime;
      this.judge.fail(failTime, events);
      return false;
    }
    this.clock = time;
    return true;
  }

  /** Does a scheduled thing at `time`. */
  private run(scheduled: Scheduled, time: number, events: GameEvent[]): void {
    const { objectIndex } = scheduled;
    switch (scheduled.action) {
      case 'circleDeadline':
        if (this.states[objectIndex]!.result === null) {
          this.judge.judgeObject(this.beatmap.hitObjects[objectIndex]!, 0, time, events);
        }
        break;
      case 'headDeadline': {
        const slider = this.sliders.runtimes[objectIndex]!;
        if (this.sliders.isHeadPending(slider)) {
          this.sliders.judgeHead(slider, 0, null, time, events);
        }
        break;
      }
      case 'sliderStart':
        this.sliders.start(this.sliders.runtimes[objectIndex]!, time, events);
        break;
      case 'sliderPoint':
        this.sliders.pointDue(
          this.sliders.runtimes[objectIndex]!,
          scheduled.eventIndex,
          time,
          events,
        );
        break;
      case 'sliderEnd':
        this.sliders.end(this.sliders.runtimes[objectIndex]!, time, events);
        break;
      case 'spinnerStart':
        this.spinners.start(
          this.spinners.runtimes[objectIndex]!,
          this.player.cursor,
          this.player.anyHeld,
          time,
          events,
        );
        break;
      case 'spinnerEnd':
        this.spinners.end(this.spinners.runtimes[objectIndex]!, time, events);
        break;
    }
  }
}
