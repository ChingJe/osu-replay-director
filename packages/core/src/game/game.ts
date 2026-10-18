/**
 * The gameplay state machine: inputs and time go in, judgements and state
 * come out. It knows nothing about rendering, audio or real time.
 *
 * Usage:
 *
 * - Create one `Game` per attempt (retry = a new instance).
 * - Convert every input event to beatmap time and feed it in with
 *   `moveCursor`, `press` and `release`; call `advance(now)` once per frame.
 *   Calls must arrive in non-decreasing time order; a time earlier than the
 *   engine's current time is treated as the current time.
 * - Every call returns the events it caused, in order. Things that happen by
 *   themselves (expired hit windows, slider ticks, spinner ends, health
 *   drain, ...) are processed in time order up to the time of the call, each
 *   at its own time, so the outcome does not depend on how often `advance`
 *   is called or on how large the gaps between calls are.
 * - Something that happens by itself at time T comes before an input at T.
 *
 * All rules work in beatmap time, so DoubleTime needs nothing here: the
 * caller simply advances beatmap time `clockRate` times faster (the DT rate,
 * 1.5 by default). Hidden is visual only.
 *
 * Notelock follows osu! stable: only the earliest unjudged circle or slider
 * head can be clicked; a click on a later, already visible one shakes it.
 */

import type { Vec2 } from '../types.ts';
import type { HitObject, ProcessedBeatmap } from '../objects/types.ts';
import { healthChangeForResult, healthChangeForSliderPoint } from '../rules/health.ts';
import {
  DOUBLE_TIME_RATE,
  modClockRate,
  modScoreMultiplier,
  normalizeMods,
} from '../rules/mods.ts';
import type { Mod } from '../rules/mods.ts';
import {
  SLIDER_EDGE_SCORE,
  SLIDER_TICK_SCORE,
  accuracy,
  computeGrade,
  difficultyMultiplier,
  scoringDrainSeconds,
  sliderResult,
} from '../rules/scoring.ts';
import type { Grade, HitCounts, HitResult } from '../rules/scoring.ts';
import { resolveClick } from './clicks.ts';
import type { Click, ClickContext } from './clicks.ts';
import { HealthMeter } from './health-meter.ts';
import { buildSchedule } from './schedule.ts';
import type { Scheduled } from './schedule.ts';
import { ScoreTally } from './score-tally.ts';
import {
  advanceTrackingGrid,
  createSliderRuntime,
  endSlider,
  isTracked,
  startSlider,
} from './slider-runtime.ts';
import type { SliderRuntime } from './slider-runtime.ts';
import {
  advanceUpdateGrid,
  createSpinnerRuntime,
  endSpinner,
  leadSpinner,
  refreshSpinnerRpm,
  resetSpinnerReference,
  startSpinner,
  turnSpinner,
} from './spinner-runtime.ts';
import type { SpinnerRuntime } from './spinner-runtime.ts';
import type {
  CircleState,
  GameEvent,
  GameInput,
  GameOptions,
  GameSnapshot,
  InputSource,
  ObjectState,
} from './types.ts';
import { distanceSquared } from './vector.ts';

/** The intro can be skipped up to this long before the first object (or `preempt`, if longer). */
export const SKIP_LEAD_TIME = 2000;

type MutableCircleState = { -readonly [K in keyof CircleState]: CircleState[K] };
type MutableObjectState = MutableCircleState | SliderRuntime['state'] | SpinnerRuntime['state'];

/**
 * Time the intro can be skipped to: `first object - max(2000, preempt)`, or
 * null for a beatmap without objects.
 */
export function skipTargetTime(beatmap: ProcessedBeatmap): number | null {
  const first = beatmap.hitObjects[0];
  if (!first) return null;
  return first.time - Math.max(SKIP_LEAD_TIME, beatmap.difficulty.preempt);
}

export class Game {
  readonly beatmap: ProcessedBeatmap;
  /** Active mods in the order NF, HD, DT. */
  readonly mods: readonly Mod[];
  /** Product of the score multipliers of the mods. */
  readonly modMultiplier: number;
  /** ScoreV1 difficulty multiplier of the beatmap. */
  readonly difficultyMultiplier: number;
  /**
   * Speed of beatmap time relative to real time: the DT rate with DT
   * (`GameOptions.dtRate`, default 1.5), otherwise 1. For the caller's clock.
   */
  readonly clockRate: number;
  /** Beatmap time the intro can be skipped to; null for a beatmap without objects. */
  readonly skipTime: number | null;

  private readonly noFail: boolean;
  private readonly hidden: boolean;
  private readonly radius: number;
  private readonly hp: number;

  /**
   * Per-object state. Slider and spinner entries are the very `state`
   * objects of their runtimes, shared by reference on purpose: the runtimes
   * update them in place and `objects` exposes them as a live view.
   */
  private readonly states: MutableObjectState[];
  private readonly sliders: (SliderRuntime | null)[];
  private readonly spinners: (SpinnerRuntime | null)[];
  private readonly schedule: readonly Scheduled[];
  private schedulePointer = 0;
  /** Circles and sliders in order: the objects a click can land on. */
  private readonly targets: readonly HitObject[];
  /** Index into `targets` of the earliest one whose circle or head may be unjudged. */
  private targetPointer = 0;
  private readonly clickContext: ClickContext;
  private readonly activeSliders: SliderRuntime[] = [];
  private readonly activeSpinners: SpinnerRuntime[] = [];

  private currentTime = Number.NEGATIVE_INFINITY;
  private readonly cursorPosition: Vec2;
  private readonly heldSources = new Set<InputSource>();

  private readonly tally: ScoreTally;
  private readonly healthMeter: HealthMeter;
  private judgedCount = 0;
  private hasFailed = false;
  private hasFinished = false;

  constructor(beatmap: ProcessedBeatmap, options: GameOptions = {}) {
    this.beatmap = beatmap;
    this.mods = normalizeMods(options.mods ?? []);
    this.modMultiplier = modScoreMultiplier(this.mods);
    this.clockRate = modClockRate(this.mods, options.dtRate ?? DOUBLE_TIME_RATE);
    this.noFail = this.mods.includes('NF');
    this.hidden = this.mods.includes('HD');

    const difficulty = beatmap.difficulty;
    this.radius = difficulty.radius;
    this.hp = difficulty.hpDrainRate;
    this.difficultyMultiplier = difficultyMultiplier({
      hpDrainRate: difficulty.hpDrainRate,
      circleSize: difficulty.circleSize,
      overallDifficulty: difficulty.overallDifficulty,
      objectCount: beatmap.hitObjects.length,
      drainSeconds: scoringDrainSeconds(beatmap.hitObjects, beatmap.breaks),
    });
    this.skipTime = skipTargetTime(beatmap);
    this.tally = new ScoreTally(this.difficultyMultiplier, this.modMultiplier);
    this.healthMeter = new HealthMeter(beatmap);

    const objects = beatmap.hitObjects;

    this.states = [];
    this.sliders = [];
    this.spinners = [];
    for (const object of objects) {
      let slider: SliderRuntime | null = null;
      let spinner: SpinnerRuntime | null = null;
      switch (object.kind) {
        case 'circle':
          this.states.push({ kind: 'circle', result: null, judgedTime: null });
          break;
        case 'slider':
          slider = createSliderRuntime(object);
          this.states.push(slider.state);
          break;
        case 'spinner':
          spinner = createSpinnerRuntime(object, difficulty.overallDifficulty);
          this.states.push(spinner.state);
          break;
      }
      this.sliders.push(slider);
      this.spinners.push(spinner);
    }

    this.targets = objects.filter((object) => object.kind !== 'spinner');
    this.schedule = buildSchedule(beatmap);
    this.cursorPosition = options.cursor
      ? { x: options.cursor.x, y: options.cursor.y }
      : { x: 256, y: 192 };
    this.clickContext = {
      targets: this.targets,
      preempt: difficulty.preempt,
      hitWindows: difficulty.hitWindows,
      isUnderCursor: (object) => this.isUnderCursor(object),
      isPending: (object) => this.isTargetPending(object),
    };
  }

  // ---------------------------------------------------------------- state

  /**
   * Time processed up to; `-Infinity` before the first call. It stops at the
   * moment of failure or of the last judgement.
   */
  get time(): number {
    return this.currentTime;
  }

  get score(): number {
    return this.tally.score;
  }

  get combo(): number {
    return this.tally.combo;
  }

  get maxCombo(): number {
    return this.tally.maxCombo;
  }

  /** 0 to 1; 1 before the first judgement. */
  get accuracy(): number {
    return accuracy(this.tally.counts);
  }

  /** 0 to 1. */
  get health(): number {
    return this.healthMeter.value;
  }

  /** Number of 300s, 100s, 50s and misses so far (live view, do not modify). */
  get counts(): Readonly<HitCounts> {
    return this.tally.counts;
  }

  /** Grade of the results so far; silver SS and S with Hidden. */
  get grade(): Grade {
    return computeGrade(this.tally.counts, this.hidden);
  }

  get failed(): boolean {
    return this.hasFailed;
  }

  /** True once every object has been judged. Never true together with `failed`. */
  get finished(): boolean {
    return this.hasFinished;
  }

  /** Whether any click source is held. */
  get held(): boolean {
    return this.heldSources.size > 0;
  }

  /** Current cursor position (live view, do not modify). */
  get cursor(): Readonly<Vec2> {
    return this.cursorPosition;
  }

  /**
   * Per-object state, same order and length as `beatmap.hitObjects`. This is
   * a live view for drawing: the entries change as the game goes on.
   */
  get objects(): readonly ObjectState[] {
    return this.states;
  }

  /** An independent deep copy of the whole observable state. */
  snapshot(): GameSnapshot {
    return {
      time: this.currentTime,
      mods: [...this.mods],
      score: this.tally.score,
      combo: this.tally.combo,
      maxCombo: this.tally.maxCombo,
      accuracy: this.accuracy,
      health: this.healthMeter.value,
      grade: this.grade,
      ...this.tally.counts,
      failed: this.hasFailed,
      finished: this.hasFinished,
      held: this.held,
      cursor: { ...this.cursorPosition },
      objects: this.states.map((state) =>
        state.kind === 'slider' ? { ...state, points: [...state.points] } : { ...state },
      ),
    };
  }

  // ----------------------------------------------------------------- skip

  /**
   * Whether the intro can be skipped at `time` (default: the engine's current
   * time): there is a skip target and it has not been reached yet.
   */
  canSkip(time: number = this.currentTime): boolean {
    if (this.ended || this.skipTime === null) return false;
    return Math.max(time, this.currentTime) < this.skipTime;
  }

  /**
   * Skips the intro: moves the engine to `skipTime` and returns it, or returns
   * null (changing nothing) when skipping is not possible at `time`. The
   * caller seeks its clock and audio to the returned time. Nothing is judged
   * or drained before the skip target, so no events result.
   */
  skip(time: number = this.currentTime): number | null {
    if (!this.canSkip(time)) return null;
    this.currentTime = this.skipTime!;
    return this.currentTime;
  }

  // --------------------------------------------------------------- inputs

  /**
   * Processes everything that happens by itself up to `time`. Like every call
   * taking a time, it throws a `RangeError` when `time` is NaN.
   */
  advance(time: number): GameEvent[] {
    const now = this.inputTime(time);
    const events: GameEvent[] = [];
    if (this.ended) return events;
    this.processUntil(now, events);
    this.refreshSpinnerRpms();
    return events;
  }

  /**
   * The cursor moved to (`x`, `y`) at `time`. A position that is not finite
   * is ignored (the cursor stays where it was); time still advances.
   */
  moveCursor(time: number, x: number, y: number): GameEvent[] {
    const now = this.inputTime(time);
    const events: GameEvent[] = [];
    if (this.ended) return events;
    this.processUntil(now, events);
    if (this.ended) return events;

    if (Number.isFinite(x) && Number.isFinite(y)) {
      // Spinners first finish turning towards where the cursor was.
      for (const spinner of this.activeSpinners) this.scoreSpinnerTurn(spinner, now, events);
      this.cursorPosition.x = x;
      this.cursorPosition.y = y;
      for (const spinner of this.activeSpinners) {
        leadSpinner(spinner, this.cursorPosition, this.held);
      }
      this.updateTracking(now, events);
    }
    this.refreshSpinnerRpms();
    return events;
  }

  /**
   * Click source `source` went down at `time`: a click at the cursor's
   * current position. Ignored when that source is already held (key repeat).
   */
  press(time: number, source: InputSource): GameEvent[] {
    const now = this.inputTime(time);
    const events: GameEvent[] = [];
    if (this.ended) return events;
    this.processUntil(now, events);
    if (this.ended || this.heldSources.has(source)) return events;

    const wasHeld = this.held;
    this.heldSources.add(source);
    if (!wasHeld) {
      // Rotation only counts while held: measure from where the cursor is now.
      for (const spinner of this.activeSpinners) {
        resetSpinnerReference(spinner, this.cursorPosition, now);
      }
    }
    this.click(now, events);
    if (!this.ended) this.updateTracking(now, events);
    this.refreshSpinnerRpms();
    return events;
  }

  /** Click source `source` went up at `time`. Ignored when it is not held. */
  release(time: number, source: InputSource): GameEvent[] {
    const now = this.inputTime(time);
    const events: GameEvent[] = [];
    if (this.ended) return events;
    this.processUntil(now, events);
    if (this.ended || !this.heldSources.has(source)) return events;

    this.letGo(now, [source], events);
    return events;
  }

  /**
   * Releases every held click source at `time`. For the caller to use when
   * key-up events may be lost, e.g. on pause or when the window loses focus.
   */
  releaseAll(time: number): GameEvent[] {
    const now = this.inputTime(time);
    const events: GameEvent[] = [];
    if (this.ended) return events;
    this.processUntil(now, events);
    if (this.ended || !this.held) return events;

    this.letGo(now, [...this.heldSources], events);
    return events;
  }

  /** Dispatches a `GameInput` to `moveCursor`, `press` or `release`. */
  applyInput(input: GameInput): GameEvent[] {
    switch (input.type) {
      case 'move':
        return this.moveCursor(input.time, input.x, input.y);
      case 'press':
        return this.press(input.time, input.source);
      case 'release':
        return this.release(input.time, input.source);
    }
  }

  // ------------------------------------------------------------ internals

  /** After a fail or after the last judgement nothing changes any more. */
  private get ended(): boolean {
    return this.hasFailed || this.hasFinished;
  }

  private letGo(time: number, sources: readonly InputSource[], events: GameEvent[]): void {
    // Spinners turn up to this moment while the key still counts as held.
    for (const spinner of this.activeSpinners) this.scoreSpinnerTurn(spinner, time, events);
    for (const source of sources) this.heldSources.delete(source);
    if (!this.held) {
      // Whatever lead the cursor had is dropped.
      for (const spinner of this.activeSpinners) {
        resetSpinnerReference(spinner, this.cursorPosition, time);
      }
    }
    this.updateTracking(time, events);
    this.refreshSpinnerRpms();
  }

  private inputTime(time: number): number {
    if (Number.isNaN(time)) throw new RangeError('Game: time is NaN');
    return Math.max(time, this.currentTime);
  }

  /** Runs everything scheduled up to and including `target`, in time order. */
  private processUntil(target: number, events: GameEvent[]): void {
    if (this.judgedCount === this.states.length) {
      // Only reachable for a beatmap without objects.
      this.currentTime = target;
      this.complete(target, events);
      return;
    }

    while (!this.ended) {
      const scheduled = this.schedule[this.schedulePointer];
      let nextTime = scheduled ? scheduled.time : Number.POSITIVE_INFINITY;
      let check: SliderRuntime | null = null;
      let update: SpinnerRuntime | null = null;
      for (const slider of this.activeSliders) {
        if (slider.nextCheck < nextTime) {
          nextTime = slider.nextCheck;
          check = slider;
        }
      }
      for (const spinner of this.activeSpinners) {
        if (spinner.nextUpdate < nextTime) {
          nextTime = spinner.nextUpdate;
          update = spinner;
        }
      }
      if (nextTime > target) break;
      if (!this.drainUntil(nextTime, events)) return;

      if (update) {
        advanceUpdateGrid(update);
        this.scoreSpinnerTurn(update, nextTime, events);
      } else if (check) {
        advanceTrackingGrid(check);
        this.evaluateTracking(check, nextTime, events);
      } else {
        this.schedulePointer++;
        this.run(scheduled!, events);
      }
    }
    if (!this.ended) this.drainUntil(target, events);
  }

  /**
   * Applies passive drain from the current time to `time` and moves the clock
   * there. Returns false when the player failed on the way (the clock then
   * stops at the moment of failure).
   */
  private drainUntil(time: number, events: GameEvent[]): boolean {
    if (time <= this.currentTime) return true;
    const failTime = this.healthMeter.drainTo(time, this.noFail, this.currentTime);
    if (failTime !== null) {
      this.currentTime = failTime;
      this.fail(failTime, events);
      return false;
    }
    this.currentTime = time;
    return true;
  }

  private run(scheduled: Scheduled, events: GameEvent[]): void {
    const { time, objectIndex } = scheduled;
    const object = this.beatmap.hitObjects[objectIndex]!;
    switch (scheduled.action) {
      case 'circleDeadline':
        if (this.states[objectIndex]!.result === null) {
          this.judgeObject(object, 0, time, events);
        }
        break;
      case 'headDeadline': {
        const slider = this.sliders[objectIndex]!;
        if (slider.state.points[slider.headIndex] === null) {
          this.judgeSliderHead(slider, false, time, events);
        }
        break;
      }
      case 'sliderStart': {
        const slider = this.sliders[objectIndex]!;
        this.activeSliders.push(slider);
        startSlider(slider);
        this.evaluateTracking(slider, time, events);
        break;
      }
      case 'sliderPoint': {
        const slider = this.sliders[objectIndex]!;
        this.evaluateTracking(slider, time, events);
        this.judgeSliderPoint(slider, scheduled.eventIndex, slider.state.tracking, time, events);
        break;
      }
      case 'sliderEnd': {
        const slider = this.sliders[objectIndex]!;
        endSlider(slider);
        this.activeSliders.splice(this.activeSliders.indexOf(slider), 1);
        this.setTracking(slider, false, time, events);
        events.push({
          type: 'sliderEnd',
          time,
          objectIndex,
          tailHit: slider.state.points[slider.tailIndex] === true,
          position: slider.slider.stackedEndPosition,
        });
        // A head that can still be clicked postpones the slider's result.
        if (slider.state.points[slider.headIndex] !== null) {
          this.finishSlider(slider, time, events);
        }
        break;
      }
      case 'spinnerStart': {
        const spinner = this.spinners[objectIndex]!;
        this.activeSpinners.push(spinner);
        startSpinner(spinner, this.cursorPosition, time);
        break;
      }
      case 'spinnerEnd': {
        const spinner = this.spinners[objectIndex]!;
        this.scoreSpinnerTurn(spinner, time, events);
        this.activeSpinners.splice(this.activeSpinners.indexOf(spinner), 1);
        this.judgeObject(object, endSpinner(spinner), time, events);
        break;
      }
    }
  }

  // --------------------------------------------------------------- clicks

  private isTargetPending(object: HitObject): boolean {
    const slider = this.sliders[object.index];
    if (slider) return slider.state.points[slider.headIndex] === null;
    return this.states[object.index]!.result === null;
  }

  /** The cursor is on the circle or slider head. */
  private isUnderCursor(object: HitObject): boolean {
    return (
      distanceSquared(this.cursorPosition, object.stackedPosition) <= this.radius * this.radius
    );
  }

  /** One click: it judges or shakes at most one circle or slider head. */
  private click(time: number, events: GameEvent[]): void {
    const targets = this.targets;
    while (
      this.targetPointer < targets.length &&
      !this.isTargetPending(targets[this.targetPointer]!)
    ) {
      this.targetPointer++;
    }

    const click = resolveClick(this.clickContext, this.targetPointer, time);
    if (click) this.applyClick(click, time, events);
  }

  private applyClick(click: Click, time: number, events: GameEvent[]): void {
    const object = click.target;
    if (click.action === 'shake') {
      events.push({ type: 'shake', time, objectIndex: object.index, reason: click.reason });
      return;
    }
    const slider = this.sliders[object.index];
    if (slider) this.judgeSliderHead(slider, click.action === 'hit', time, events);
    else this.judgeObject(object, click.result, time, events);
  }

  // ----------------------------------------------------------- judgements

  /**
   * A miss that resets the combo. The event is only emitted when there was a
   * combo to lose.
   */
  private breakCombo(time: number, events: GameEvent[]): void {
    const lost = this.tally.breakCombo();
    if (lost > 0) events.push({ type: 'comboBreak', time, combo: lost });
  }

  private changeHealth(delta: number, time: number, events: GameEvent[]): void {
    this.healthMeter.change(delta, time);
    if (this.healthMeter.value <= 0 && !this.noFail && !this.ended) this.fail(time, events);
  }

  private fail(time: number, events: GameEvent[]): void {
    this.hasFailed = true;
    // Nothing is tracked any more; say so before the game stops talking.
    for (const slider of this.activeSliders) this.setTracking(slider, false, time, events);
    this.refreshSpinnerRpms();
    events.push({ type: 'failed', time });
  }

  private complete(time: number, events: GameEvent[]): void {
    this.hasFinished = true;
    events.push({ type: 'completed', time });
  }

  /** Gives a circle, a whole slider or a spinner its result. */
  private judgeObject(
    object: HitObject,
    result: HitResult,
    time: number,
    events: GameEvent[],
  ): void {
    const state = this.states[object.index]!;
    state.result = result;
    state.judgedTime = time;

    const scoreGained = this.tally.addResult(result, object.kind !== 'slider');

    events.push({
      type: 'judgement',
      time,
      objectIndex: object.index,
      objectKind: object.kind,
      result,
      position: object.kind === 'slider' ? object.stackedEndPosition : object.stackedPosition,
      scoreGained,
      combo: result === 0 ? 0 : this.tally.combo,
    });
    if (result === 0) this.breakCombo(time, events);

    this.changeHealth(healthChangeForResult(result, this.hp), time, events);
    this.judgedCount++;
    if (!this.ended && this.judgedCount === this.states.length) this.complete(time, events);
  }

  private judgeSliderPoint(
    slider: SliderRuntime,
    eventIndex: number,
    hit: boolean,
    time: number,
    events: GameEvent[],
  ): void {
    const event = slider.slider.events[eventIndex]!;
    slider.state.points[eventIndex] = hit;
    const isTail = event.kind === 'tail';

    let scoreGained = 0;
    if (hit) {
      scoreGained = event.kind === 'tick' ? SLIDER_TICK_SCORE : SLIDER_EDGE_SCORE;
      this.tally.addPoint(scoreGained);
    }
    // A missed tail keeps the combo.
    const breaksCombo = !hit && !isTail;
    events.push({
      type: 'sliderPoint',
      time,
      objectIndex: slider.slider.index,
      eventIndex,
      kind: event.kind,
      hit,
      position: event.stackedPosition,
      scoreGained,
      combo: breaksCombo ? 0 : this.tally.combo,
    });
    if (breaksCombo) this.breakCombo(time, events);
    if (!isTail) this.changeHealth(healthChangeForSliderPoint(hit, this.hp), time, events);
  }

  private judgeSliderHead(
    slider: SliderRuntime,
    hit: boolean,
    time: number,
    events: GameEvent[],
  ): void {
    slider.state.headJudgedTime = time;
    this.judgeSliderPoint(slider, slider.headIndex, hit, time, events);
    if (slider.ended && !this.ended) this.finishSlider(slider, time, events);
  }

  private finishSlider(slider: SliderRuntime, time: number, events: GameEvent[]): void {
    const points = slider.state.points;
    let hitCount = 0;
    for (const point of points) if (point === true) hitCount++;
    this.judgeObject(slider.slider, sliderResult(hitCount, points.length), time, events);
  }

  // ------------------------------------------------------ slider tracking

  private setTracking(
    slider: SliderRuntime,
    tracking: boolean,
    time: number,
    events: GameEvent[],
  ): void {
    if (slider.state.tracking === tracking) return;
    slider.state.tracking = tracking;
    events.push({ type: 'sliderTracking', time, objectIndex: slider.slider.index, tracking });
  }

  /** Decides whether the slider is tracked at `time` (which must be within its lifetime). */
  private evaluateTracking(slider: SliderRuntime, time: number, events: GameEvent[]): void {
    const tracking = isTracked(slider, this.held, this.cursorPosition, this.radius, time);
    this.setTracking(slider, tracking, time, events);
  }

  private updateTracking(time: number, events: GameEvent[]): void {
    for (const slider of this.activeSliders) this.evaluateTracking(slider, time, events);
  }

  // ------------------------------------------------------------- spinners

  /** Turns an active spinner up to `time` and scores the rotations it completes. */
  private scoreSpinnerTurn(spinner: SpinnerRuntime, time: number, events: GameEvent[]): void {
    for (const spin of turnSpinner(spinner, time, this.held)) {
      this.tally.addBonus(spin.scoreGained);
      events.push(spin);
    }
  }

  private refreshSpinnerRpms(): void {
    for (const spinner of this.activeSpinners) refreshSpinnerRpm(spinner, this.currentTime);
  }
}

/** Creates the engine for one attempt at `beatmap`. */
export function createGame(beatmap: ProcessedBeatmap, options: GameOptions = {}): Game {
  return new Game(beatmap, options);
}
