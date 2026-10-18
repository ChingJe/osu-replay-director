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
 * - Something that happens by itself at time T comes before an input at T,
 *   or after it when the rule set says `inputsBeforeEvents`.
 *
 * All rules work in beatmap time, so the speed mods need nothing here: the
 * caller simply advances beatmap time `clockRate` times faster. Hidden is
 * visual only.
 *
 * Whatever differs between game clients (hit windows, what a click does,
 * slider and spinner results, scoring, health and failing) comes from the
 * rule set, `GameOptions.rules` (stable's by default).
 */

import type { Vec2 } from '../types.ts';
import type { HitObject, ProcessedBeatmap } from '../objects/types.ts';
import { clockRate, normalizeMods } from '../rules/mods.ts';
import type { AppliedMod } from '../rules/mods.ts';
import { stableRules } from '../rules/stable/rules.ts';
import type {
  ClickResolution,
  Grade,
  HealthProcessor,
  HitCounts,
  HitResult,
  HitWindows,
  Judgement,
  RuleSet,
  ScoreProcessor,
} from '../rules/types.ts';
import { buildSchedule } from './schedule.ts';
import type { Scheduled } from './schedule.ts';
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
import { distanceSquared } from '../math.ts';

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
  /** Active mods without duplicates, in canonical order (see `normalizeMods`). */
  readonly mods: readonly AppliedMod[];
  /** The rules this game judges, scores and fails by. */
  readonly rules: RuleSet;
  /** Hit windows of circles and slider heads, from the rule set. */
  readonly hitWindows: Readonly<HitWindows>;
  /** Score, combo, counts, accuracy and grade, kept by the rule set's processor. */
  readonly scoreProcessor: ScoreProcessor;
  /** Health and failing, kept by the rule set's processor. */
  readonly healthProcessor: HealthProcessor;
  /**
   * Speed of beatmap time relative to real time (see `clockRate`). For the
   * caller's clock.
   */
  readonly clockRate: number;
  /** Beatmap time the intro can be skipped to; null for a beatmap without objects. */
  readonly skipTime: number | null;

  private readonly radius: number;
  /** Interval of the evaluation grid; null when only inputs are evaluation points. */
  private readonly gridInterval: number | null;
  private readonly inputsBeforeEvents: boolean;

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
  private readonly activeSliders: SliderRuntime[] = [];
  private readonly activeSpinners: SpinnerRuntime[] = [];

  private currentTime = Number.NEGATIVE_INFINITY;
  private readonly cursorPosition: Vec2;
  private readonly heldSources = new Set<InputSource>();

  private judgedCount = 0;
  private hasFailed = false;
  private hasFinished = false;

  constructor(beatmap: ProcessedBeatmap, options: GameOptions = {}) {
    this.beatmap = beatmap;
    this.mods = normalizeMods(options.mods ?? []);
    this.rules = options.rules ?? stableRules;
    this.clockRate = clockRate(this.mods);
    const evaluation = this.rules.evaluation;
    this.gridInterval = evaluation.kind === 'fixedGrid' ? evaluation.interval : null;
    this.inputsBeforeEvents = this.rules.inputsBeforeEvents;

    const difficulty = beatmap.difficulty;
    this.radius = difficulty.radius;
    this.hitWindows = this.rules.hitWindows(difficulty, this.mods);
    this.skipTime = skipTargetTime(beatmap);
    this.scoreProcessor = this.rules.createScoreProcessor(beatmap, this.mods);
    this.healthProcessor = this.rules.createHealthProcessor(beatmap, this.mods);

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
          spinner = createSpinnerRuntime(
            object,
            this.rules.spinnerRequirement(difficulty, object.endTime - object.time, this.mods),
          );
          this.states.push(spinner.state);
          break;
      }
      this.sliders.push(slider);
      this.spinners.push(spinner);
    }

    this.targets = objects.filter((object) => object.kind !== 'spinner');
    this.schedule = buildSchedule(beatmap, this.hitWindows);
    this.cursorPosition = options.cursor
      ? { x: options.cursor.x, y: options.cursor.y }
      : { x: 256, y: 192 };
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
    return this.scoreProcessor.score;
  }

  get combo(): number {
    return this.scoreProcessor.combo;
  }

  get maxCombo(): number {
    return this.scoreProcessor.maxCombo;
  }

  /** 0 to 1; 1 before the first judgement. */
  get accuracy(): number {
    return this.scoreProcessor.accuracy;
  }

  /** 0 to 1. */
  get health(): number {
    return this.healthProcessor.value;
  }

  /** Number of 300s, 100s, 50s and misses so far (live view, do not modify). */
  get counts(): Readonly<HitCounts> {
    return this.scoreProcessor.counts;
  }

  /** Grade of the results so far. */
  get grade(): Grade {
    return this.scoreProcessor.grade;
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
      mods: this.mods.map((mod) =>
        mod.settings ? { acronym: mod.acronym, settings: { ...mod.settings } } : { ...mod },
      ),
      score: this.scoreProcessor.score,
      combo: this.scoreProcessor.combo,
      maxCombo: this.scoreProcessor.maxCombo,
      accuracy: this.accuracy,
      health: this.healthProcessor.value,
      grade: this.grade,
      ...this.scoreProcessor.counts,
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
    return this.input(time, (now, events) => {
      if (!(Number.isFinite(x) && Number.isFinite(y))) {
        this.refreshSpinnerRpms();
        return;
      }
      // Spinners first finish turning towards where the cursor was.
      for (const spinner of this.activeSpinners) this.scoreSpinnerTurn(spinner, now, events);
      this.cursorPosition.x = x;
      this.cursorPosition.y = y;
      for (const spinner of this.activeSpinners) {
        leadSpinner(spinner, this.cursorPosition, this.held);
      }
      this.updateTracking(now, events);
      this.refreshSpinnerRpms();
    });
  }

  /**
   * Click source `source` went down at `time`: a click at the cursor's
   * current position. Ignored when that source is already held (key repeat).
   */
  press(time: number, source: InputSource): GameEvent[] {
    return this.input(time, (now, events) => {
      if (this.heldSources.has(source)) return;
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
    });
  }

  /** Click source `source` went up at `time`. Ignored when it is not held. */
  release(time: number, source: InputSource): GameEvent[] {
    return this.input(time, (now, events) => {
      if (this.heldSources.has(source)) this.letGo(now, [source], events);
    });
  }

  /**
   * Releases every held click source at `time`. For the caller to use when
   * key-up events may be lost, e.g. on pause or when the window loses focus.
   */
  releaseAll(time: number): GameEvent[] {
    return this.input(time, (now, events) => {
      if (this.held) this.letGo(now, [...this.heldSources], events);
    });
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

  /**
   * Runs an input at `time`: what happens by itself up to then (with
   * `inputsBeforeEvents`, only what comes strictly before), then `apply`,
   * then the rest at the same time.
   */
  private input(time: number, apply: (now: number, events: GameEvent[]) => void): GameEvent[] {
    const now = this.inputTime(time);
    const events: GameEvent[] = [];
    if (this.ended) return events;
    this.processUntil(now, events, !this.inputsBeforeEvents);
    if (this.ended) return events;
    apply(now, events);
    if (this.inputsBeforeEvents && !this.ended) {
      this.processUntil(now, events, true);
      this.refreshSpinnerRpms();
    }
    return events;
  }

  private inputTime(time: number): number {
    if (Number.isNaN(time)) throw new RangeError('Game: time is NaN');
    return Math.max(time, this.currentTime);
  }

  /**
   * Runs everything scheduled up to `target`, in time order: including what
   * is scheduled at `target` itself when `inclusive`, otherwise only what
   * comes before (the clock and drain still reach `target`).
   */
  private processUntil(target: number, events: GameEvent[], inclusive = true): void {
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
      if (nextTime > target || (!inclusive && nextTime === target)) break;
      if (!this.drainUntil(nextTime, events)) return;

      if (update) {
        advanceUpdateGrid(update, this.gridInterval!);
        this.scoreSpinnerTurn(update, nextTime, events);
      } else if (check) {
        advanceTrackingGrid(check, this.gridInterval!);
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
    const failTime = this.healthProcessor.drainTo(time, this.currentTime);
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
        startSlider(slider, this.gridInterval);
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
        startSpinner(spinner, this.cursorPosition, time, this.gridInterval);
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

    const click = this.rules.resolveClick({
      time,
      targets,
      first: this.targetPointer,
      preempt: this.beatmap.difficulty.preempt,
      hitWindows: this.hitWindows,
      isUnderCursor: (object) => this.isUnderCursor(object),
      isPending: (object) => this.isTargetPending(object),
    });
    if (click) this.applyClick(click, time, events);
  }

  private applyClick(click: ClickResolution, time: number, events: GameEvent[]): void {
    const object = click.target;
    if (click.action === 'shake') {
      events.push({ type: 'shake', time, objectIndex: object.index, reason: click.reason });
      return;
    }
    for (const missed of click.missedBefore ?? []) {
      if (this.ended) return;
      if (this.isTargetPending(missed)) this.judgeTarget(missed, false, 0, time, events);
    }
    if (!this.ended) this.judgeTarget(object, click.action === 'hit', click.result, time, events);
  }

  /** Judges a circle (with `result`) or a slider head (hit or missed). */
  private judgeTarget(
    object: HitObject,
    hit: boolean,
    result: HitResult,
    time: number,
    events: GameEvent[],
  ): void {
    const slider = this.sliders[object.index];
    if (slider) this.judgeSliderHead(slider, hit, time, events);
    else this.judgeObject(object, result, time, events);
  }

  // ----------------------------------------------------------- judgements

  /** Reports the combo a judgement broke; nothing when there was none to lose. */
  private reportComboBreak(lost: number, time: number, events: GameEvent[]): void {
    if (lost > 0) events.push({ type: 'comboBreak', time, combo: lost });
  }

  private applyHealth(judgement: Judgement, time: number, events: GameEvent[]): void {
    if (this.healthProcessor.apply(judgement, time) && !this.ended) this.fail(time, events);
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
    });
    this.reportComboBreak(comboLost, time, events);

    this.applyHealth(judgement, time, events);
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
    const judgement: Judgement = { type: 'sliderPoint', slider: slider.slider, point: event, hit };
    const { scoreGained, comboLost } = this.scoreProcessor.apply(judgement);
    events.push({
      type: 'sliderPoint',
      time,
      objectIndex: slider.slider.index,
      eventIndex,
      kind: event.kind,
      hit,
      position: event.stackedPosition,
      scoreGained,
      combo: this.scoreProcessor.combo,
    });
    this.reportComboBreak(comboLost, time, events);
    this.applyHealth(judgement, time, events);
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
    const result = this.rules.sliderResult({ slider: slider.slider, points: slider.state.points });
    this.judgeObject(slider.slider, result, time, events);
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
      const { scoreGained } = this.scoreProcessor.apply({
        type: 'spinnerSpin',
        spinner: spinner.spinner,
        spins: spin.spins,
        bonus: spin.bonus,
      });
      events.push({ ...spin, scoreGained });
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
