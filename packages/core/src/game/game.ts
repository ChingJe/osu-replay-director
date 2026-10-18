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
import { sliderBallPositionAt } from '../objects/slider.ts';
import type { HitObject, ProcessedBeatmap, Slider, Spinner } from '../objects/types.ts';
import {
  HEALTH_CONSTANTS,
  drainRanges,
  healthChangeForResult,
  healthChangeForSliderPoint,
  healthDrainPerMs,
  timeAfterWithinRanges,
  timeWithinRanges,
} from '../rules/health.ts';
import type { TimeRange } from '../rules/health.ts';
import {
  DOUBLE_TIME_RATE,
  modClockRate,
  modScoreMultiplier,
  normalizeMods,
} from '../rules/mods.ts';
import type { Mod } from '../rules/mods.ts';
import {
  EARLY_MISS_WINDOW,
  SLIDER_EDGE_SCORE,
  SLIDER_TICK_SCORE,
  accuracy,
  computeGrade,
  difficultyMultiplier,
  hitScore,
  resultForTimingError,
  scoringDrainSeconds,
  sliderResult,
} from '../rules/scoring.ts';
import type { Grade, HitCounts, HitResult } from '../rules/scoring.ts';
import {
  SPINNER_BONUS_SCORE,
  SPINNER_MAX_SPEED,
  SPINNER_SPIN_SCORE,
  spinnerProgress,
  spinnerRequiredSpins,
  spinnerResult,
} from '../rules/spinner.ts';
import type {
  CircleState,
  GameEvent,
  GameInput,
  GameOptions,
  GameSnapshot,
  InputSource,
  ObjectState,
  SliderState,
  SpinnerState,
} from './types.ts';

/** While a slider is tracked, the cursor may stray this many radii from the ball. */
export const SLIDER_FOLLOW_SCALE = 2.4;

/**
 * Slider tracking is re-evaluated at every input, at every scoring point and
 * on a fixed grid of this many milliseconds counted from the slider's start
 * (the ball moves even when the cursor does not). The grid is fixed rather
 * than tied to `advance` calls so that results do not depend on frame rate.
 */
export const SLIDER_TRACKING_INTERVAL = 8;

/** The intro can be skipped up to this long before the first object (or `preempt`, if longer). */
export const SKIP_LEAD_TIME = 2000;

/**
 * A spinner turns towards the cursor on a fixed grid of this many milliseconds
 * counted from its start (and at every input), for the same reason as
 * `SLIDER_TRACKING_INTERVAL`.
 */
export const SPINNER_UPDATE_INTERVAL = 8;

/**
 * How far (in radians) the cursor may get ahead of the spinner before the
 * excess is dropped. The spinner turns at most `SPINNER_MAX_SPEED`; a cursor
 * that is faster pulls it along at that speed, and once the cursor stops the
 * spinner coasts for at most this lead.
 */
export const SPINNER_MAX_LEAD = Math.PI;

/** Length of the window over which a spinner's RPM is averaged. */
export const SPINNER_RPM_WINDOW = 600;

const TWO_PI = Math.PI * 2;

type Mutable<T> = { -readonly [K in keyof T]: T[K] };
type MutableSliderState = Omit<Mutable<SliderState>, 'points'> & { points: (boolean | null)[] };
type MutableObjectState = Mutable<CircleState> | MutableSliderState | Mutable<SpinnerState>;

/** Order of things scheduled for the same time. */
const PRIORITY_START = 0;
const PRIORITY_POINT = 1;
const PRIORITY_DEADLINE = 2;
const PRIORITY_END = 3;

type ScheduledAction =
  | 'circleDeadline'
  | 'headDeadline'
  | 'sliderStart'
  | 'sliderPoint'
  | 'sliderEnd'
  | 'spinnerStart'
  | 'spinnerEnd';

/** Something that happens by itself at a time known in advance. */
interface Scheduled {
  time: number;
  priority: number;
  objectIndex: number;
  /** Index into `Slider.events` for `sliderPoint`, otherwise 0. */
  eventIndex: number;
  action: ScheduledAction;
}

interface SliderRuntime {
  slider: Slider;
  state: MutableSliderState;
  headIndex: number;
  tailIndex: number;
  /** The slider's end time has passed. */
  ended: boolean;
  /** Next time on the tracking grid, `Infinity` once past the slider's end. */
  nextCheck: number;
}

/** What a click does to a circle or slider head. */
interface Click {
  target: HitObject;
  /** 'hit' and 'miss' judge the circle or slider head; 'shake' leaves it unjudged. */
  action: 'hit' | 'miss' | 'shake';
  /** Result of a circle that is hit. */
  result: HitResult;
  /** Why the object shakes. */
  reason: 'notelock' | 'early';
}

interface SpinnerRuntime {
  spinner: Spinner;
  state: Mutable<SpinnerState>;
  /** Angle of the cursor around the centre at its last sample. */
  cursorAngle: number;
  /**
   * Angle the spinner (`state.angle`) is turning towards: where the cursor
   * has led it, in the same unwrapped radians.
   */
  target: number;
  /** Time up to which the spinner has been turned. */
  lastUpdate: number;
  /** Next time on the update grid, `Infinity` once past the spinner's end. */
  nextUpdate: number;
  /** `state.angle` at the completion of the last full rotation. */
  angleAtLastSpin: number;
  /** Furthest the current rotation has got from `angleAtLastSpin`, 0 to 2π. */
  currentSpinMax: number;
  /** History of `totalRotation` for the RPM display, oldest first. */
  history: { time: number; rotation: number }[];
}

function distanceSquared(a: Readonly<Vec2>, b: Readonly<Vec2>): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return dx * dx + dy * dy;
}

function buildSchedule(beatmap: ProcessedBeatmap): Scheduled[] {
  const hit50 = beatmap.difficulty.hitWindows.hit50;
  const schedule: Scheduled[] = [];
  const add = (
    time: number,
    priority: number,
    objectIndex: number,
    action: ScheduledAction,
    eventIndex = 0,
  ): void => {
    schedule.push({ time, priority, objectIndex, eventIndex, action });
  };

  for (const object of beatmap.hitObjects) {
    switch (object.kind) {
      case 'circle':
        add(object.time + hit50, PRIORITY_DEADLINE, object.index, 'circleDeadline');
        break;
      case 'slider':
        add(object.time, PRIORITY_START, object.index, 'sliderStart');
        object.events.forEach((event, eventIndex) => {
          if (event.kind === 'head') return;
          add(event.time, PRIORITY_POINT, object.index, 'sliderPoint', eventIndex);
        });
        add(object.time + hit50, PRIORITY_DEADLINE, object.index, 'headDeadline');
        add(object.endTime, PRIORITY_END, object.index, 'sliderEnd');
        break;
      case 'spinner':
        add(object.time, PRIORITY_START, object.index, 'spinnerStart');
        add(object.endTime, PRIORITY_END, object.index, 'spinnerEnd');
        break;
    }
  }

  return schedule.sort(
    (a, b) =>
      a.time - b.time ||
      a.priority - b.priority ||
      a.objectIndex - b.objectIndex ||
      a.eventIndex - b.eventIndex,
  );
}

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
  private readonly drainPerMs: number;
  private readonly drainRanges: readonly TimeRange[];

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

  private currentScore = 0;
  private currentCombo = 0;
  private highestCombo = 0;
  private currentHealth: number = HEALTH_CONSTANTS.initial;
  /** Health right after the last judgement that changed it, and when that was. */
  private healthAnchor: number = HEALTH_CONSTANTS.initial;
  private healthAnchorTime = Number.NEGATIVE_INFINITY;
  private readonly hitCounts: HitCounts = { count300: 0, count100: 0, count50: 0, countMiss: 0 };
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

    const objects = beatmap.hitObjects;
    const first = objects[0];
    let lastEnd = Number.NEGATIVE_INFINITY;
    for (const object of objects) lastEnd = Math.max(lastEnd, object.endTime);
    this.drainPerMs = healthDrainPerMs(this.hp);
    this.drainRanges = first ? drainRanges(first.time, lastEnd, beatmap.breaks) : [];

    this.states = [];
    this.sliders = [];
    this.spinners = [];
    for (const object of objects) {
      let slider: SliderRuntime | null = null;
      let spinner: SpinnerRuntime | null = null;
      switch (object.kind) {
        case 'circle':
          this.states.push({
            kind: 'circle',
            result: null,
            judgedTime: null,
          });
          break;
        case 'slider': {
          const state: MutableSliderState = {
            kind: 'slider',
            result: null,
            judgedTime: null,
            points: object.events.map(() => null),
            headJudgedTime: null,
            tracking: false,
          };
          this.states.push(state);
          slider = {
            slider: object,
            state,
            headIndex: object.events.findIndex((event) => event.kind === 'head'),
            tailIndex: object.events.findIndex((event) => event.kind === 'tail'),
            ended: false,
            nextCheck: Number.POSITIVE_INFINITY,
          };
          break;
        }
        case 'spinner': {
          const requiredSpins = spinnerRequiredSpins(
            object.endTime - object.time,
            difficulty.overallDifficulty,
          );
          const state: Mutable<SpinnerState> = {
            kind: 'spinner',
            result: null,
            judgedTime: null,
            requiredSpins,
            angle: 0,
            totalRotation: 0,
            spins: 0,
            progress: spinnerProgress(0, requiredSpins),
            cleared: requiredSpins === 0,
            rpm: 0,
          };
          this.states.push(state);
          spinner = {
            spinner: object,
            state,
            cursorAngle: 0,
            target: 0,
            lastUpdate: object.time,
            nextUpdate: Number.POSITIVE_INFINITY,
            angleAtLastSpin: 0,
            currentSpinMax: 0,
            history: [],
          };
          break;
        }
      }
      this.sliders.push(slider);
      this.spinners.push(spinner);
    }

    this.targets = objects.filter((object) => object.kind !== 'spinner');
    this.schedule = buildSchedule(beatmap);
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
    return this.currentScore;
  }

  get combo(): number {
    return this.currentCombo;
  }

  get maxCombo(): number {
    return this.highestCombo;
  }

  /** 0 to 1; 1 before the first judgement. */
  get accuracy(): number {
    return accuracy(this.hitCounts);
  }

  /** 0 to 1. */
  get health(): number {
    return this.currentHealth;
  }

  /** Number of 300s, 100s, 50s and misses so far (live view, do not modify). */
  get counts(): Readonly<HitCounts> {
    return this.hitCounts;
  }

  /** Grade of the results so far; silver SS and S with Hidden. */
  get grade(): Grade {
    return computeGrade(this.hitCounts, this.hidden);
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
      score: this.currentScore,
      combo: this.currentCombo,
      maxCombo: this.highestCombo,
      accuracy: this.accuracy,
      health: this.currentHealth,
      grade: this.grade,
      ...this.hitCounts,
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
    this.refreshSpinnerRpm();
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
      for (const spinner of this.activeSpinners) this.turnSpinner(spinner, now, events);
      this.cursorPosition.x = x;
      this.cursorPosition.y = y;
      for (const spinner of this.activeSpinners) this.leadSpinner(spinner);
      this.updateTracking(now, events);
    }
    this.refreshSpinnerRpm();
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
      for (const spinner of this.activeSpinners) this.resetSpinnerReference(spinner, now);
    }
    this.click(now, events);
    if (!this.ended) this.updateTracking(now, events);
    this.refreshSpinnerRpm();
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
    for (const spinner of this.activeSpinners) this.turnSpinner(spinner, time, events);
    for (const source of sources) this.heldSources.delete(source);
    if (!this.held) {
      // Whatever lead the cursor had is dropped.
      for (const spinner of this.activeSpinners) this.resetSpinnerReference(spinner, time);
    }
    this.updateTracking(time, events);
    this.refreshSpinnerRpm();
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
        update.nextUpdate += SPINNER_UPDATE_INTERVAL;
        if (update.nextUpdate >= update.spinner.endTime) {
          update.nextUpdate = Number.POSITIVE_INFINITY;
        }
        this.turnSpinner(update, nextTime, events);
      } else if (check) {
        check.nextCheck += SLIDER_TRACKING_INTERVAL;
        if (check.nextCheck >= check.slider.endTime) check.nextCheck = Number.POSITIVE_INFINITY;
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
   *
   * Health is always derived from its value at the last judgement (the
   * anchor) and the drain time since, never accumulated call by call, so it
   * does not depend on how often the engine is advanced.
   */
  private drainUntil(time: number, events: GameEvent[]): boolean {
    if (time <= this.currentTime) return true;
    const drainTime = timeWithinRanges(this.drainRanges, this.healthAnchorTime, time);
    const health = this.healthAnchor - drainTime * this.drainPerMs;
    if (health > 0 || drainTime <= 0) {
      this.currentHealth = health;
    } else if (this.noFail) {
      this.setHealth(0, time);
    } else {
      const failTime =
        timeAfterWithinRanges(
          this.drainRanges,
          this.healthAnchorTime,
          this.healthAnchor / this.drainPerMs,
        ) ?? time;
      this.currentTime = Math.min(time, Math.max(failTime, this.currentTime));
      this.setHealth(0, this.currentTime);
      this.fail(this.currentTime, events);
      return false;
    }
    this.currentTime = time;
    return true;
  }

  private setHealth(health: number, time: number): void {
    this.currentHealth = health;
    this.healthAnchor = health;
    this.healthAnchorTime = time;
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
        const firstCheck = slider.slider.time + SLIDER_TRACKING_INTERVAL;
        slider.nextCheck =
          firstCheck < slider.slider.endTime ? firstCheck : Number.POSITIVE_INFINITY;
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
        slider.ended = true;
        slider.nextCheck = Number.POSITIVE_INFINITY;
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
        this.resetSpinnerReference(spinner, time);
        const firstUpdate = time + SPINNER_UPDATE_INTERVAL;
        spinner.nextUpdate =
          firstUpdate < spinner.spinner.endTime ? firstUpdate : Number.POSITIVE_INFINITY;
        spinner.history.push({ time, rotation: 0 });
        break;
      }
      case 'spinnerEnd': {
        const spinner = this.spinners[objectIndex]!;
        this.turnSpinner(spinner, time, events);
        spinner.nextUpdate = Number.POSITIVE_INFINITY;
        this.activeSpinners.splice(this.activeSpinners.indexOf(spinner), 1);
        spinner.state.rpm = 0;
        spinner.history.length = 0;
        const progress = spinnerProgress(
          spinner.state.totalRotation / TWO_PI,
          spinner.state.requiredSpins,
        );
        this.judgeObject(object, spinnerResult(progress), time, events);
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

    const click = this.resolveClick(time);
    if (click) this.applyClick(click, time, events);
  }

  /**
   * Index into `targets` of the earliest unjudged one, or -1.
   * `targetPointer` must be up to date.
   *
   * The search gives up at one that has not started to appear: any object
   * after it is not visible either, and a click does nothing to an object
   * that far away (`preempt` is never shorter than `EARLY_MISS_WINDOW`).
   */
  private earliestTarget(time: number): number {
    const targets = this.targets;
    const { preempt } = this.beatmap.difficulty;
    for (let i = this.targetPointer; i < targets.length; i++) {
      const object = targets[i]!;
      if (this.isTargetPending(object)) return i;
      if (object.time - preempt > time) break;
    }
    return -1;
  }

  /**
   * What a click does under stable's notelock: only the earliest unjudged
   * circle or slider head can be hit.
   */
  private resolveClick(time: number): Click | null {
    const targets = this.targets;
    const first = this.earliestTarget(time);
    if (first < 0) return null;
    const earliest = targets[first]!;
    const { preempt, hitWindows } = this.beatmap.difficulty;

    if (this.isUnderCursor(earliest)) {
      const error = time - earliest.time;
      const result = resultForTimingError(error, hitWindows);
      if (result !== null) {
        return { target: earliest, action: 'hit', result, reason: 'early' };
      }
      if (error > -EARLY_MISS_WINDOW) {
        // Too early for the 50 window. (Too late cannot happen: the deadline
        // has already judged the object by then.)
        return { target: earliest, action: 'miss', result: 0, reason: 'early' };
      }
      if (time >= earliest.time - preempt) {
        return { target: earliest, action: 'shake', result: 0, reason: 'early' };
      }
      return null;
    }

    // Notelock: a click on a later, already visible object only shakes it.
    for (let i = first + 1; i < targets.length; i++) {
      const object = targets[i]!;
      if (object.time - preempt > time) break;
      if (this.isTargetPending(object) && this.isUnderCursor(object)) {
        return { target: object, action: 'shake', result: 0, reason: 'notelock' };
      }
    }
    return null;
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

  private increaseCombo(): void {
    this.currentCombo++;
    if (this.currentCombo > this.highestCombo) this.highestCombo = this.currentCombo;
  }

  /**
   * A miss that resets the combo. The event is only emitted when there was a
   * combo to lose.
   */
  private breakCombo(time: number, events: GameEvent[]): void {
    if (this.currentCombo > 0) {
      events.push({ type: 'comboBreak', time, combo: this.currentCombo });
      this.currentCombo = 0;
    }
  }

  private changeHealth(delta: number, time: number, events: GameEvent[]): void {
    this.setHealth(Math.min(1, Math.max(0, this.currentHealth + delta)), time);
    if (this.currentHealth <= 0 && !this.noFail && !this.ended) this.fail(time, events);
  }

  private fail(time: number, events: GameEvent[]): void {
    this.hasFailed = true;
    // Nothing is tracked any more; say so before the game stops talking.
    for (const slider of this.activeSliders) this.setTracking(slider, false, time, events);
    this.refreshSpinnerRpm();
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

    // The combo counts the hits before this one. A slider's own result adds
    // no combo: its scoring points already did.
    const scoreGained = hitScore(
      result,
      this.currentCombo,
      this.difficultyMultiplier,
      this.modMultiplier,
    );
    this.currentScore += scoreGained;
    if (result === 300) this.hitCounts.count300++;
    else if (result === 100) this.hitCounts.count100++;
    else if (result === 50) this.hitCounts.count50++;
    else this.hitCounts.countMiss++;
    if (result !== 0 && object.kind !== 'slider') this.increaseCombo();

    events.push({
      type: 'judgement',
      time,
      objectIndex: object.index,
      objectKind: object.kind,
      result,
      position: object.kind === 'slider' ? object.stackedEndPosition : object.stackedPosition,
      scoreGained,
      combo: result === 0 ? 0 : this.currentCombo,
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
      this.currentScore += scoreGained;
      this.increaseCombo();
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
      combo: breaksCombo ? 0 : this.currentCombo,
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
    let tracking = false;
    if (this.held) {
      const reach = this.radius * (slider.state.tracking ? SLIDER_FOLLOW_SCALE : 1);
      const ball = sliderBallPositionAt(slider.slider, time);
      tracking = distanceSquared(this.cursorPosition, ball) <= reach * reach;
    }
    this.setTracking(slider, tracking, time, events);
  }

  private updateTracking(time: number, events: GameEvent[]): void {
    for (const slider of this.activeSliders) this.evaluateTracking(slider, time, events);
  }

  // ------------------------------------------------------------- spinners

  private cursorAngleAround(centre: Readonly<Vec2>): number {
    return Math.atan2(this.cursorPosition.y - centre.y, this.cursorPosition.x - centre.x);
  }

  /** Starts measuring from where the cursor and the spinner are now. */
  private resetSpinnerReference(spinner: SpinnerRuntime, time: number): void {
    spinner.cursorAngle = this.cursorAngleAround(spinner.spinner.stackedPosition);
    spinner.target = spinner.state.angle;
    spinner.lastUpdate = time;
  }

  /**
   * Accounts for a new cursor position on an active spinner: while a key is
   * held, the cursor's angle change (the shortest way round) leads the
   * spinner's target along.
   */
  private leadSpinner(spinner: SpinnerRuntime): void {
    const angle = this.cursorAngleAround(spinner.spinner.stackedPosition);
    let delta = angle - spinner.cursorAngle;
    spinner.cursorAngle = angle;
    if (!this.held) return;

    if (delta > Math.PI) delta -= TWO_PI;
    else if (delta < -Math.PI) delta += TWO_PI;
    const centre = spinner.state.angle;
    spinner.target = Math.min(
      centre + SPINNER_MAX_LEAD,
      Math.max(centre - SPINNER_MAX_LEAD, spinner.target + delta),
    );
  }

  /**
   * Turns an active spinner towards its target for the time since it was last
   * turned, at no more than the speed cap, and counts the rotation.
   *
   * Counting follows osu!lazer's `SpinnerSpinHistory` (Copyright (c) ppy Pty
   * Ltd, MIT Licence): the angle is signed, and
   * within the current rotation only progress beyond the furthest point
   * reached so far counts. Wiggling back and forth therefore earns nothing,
   * and after a change of direction the partial rotation has to be undone
   * before the new direction makes progress.
   */
  private turnSpinner(spinner: SpinnerRuntime, time: number, events: GameEvent[]): void {
    const elapsed = time - spinner.lastUpdate;
    spinner.lastUpdate = time;
    if (!this.held || !(elapsed > 0)) return;

    const state = spinner.state;
    const cap = SPINNER_MAX_SPEED * elapsed;
    const delta = Math.min(cap, Math.max(-cap, spinner.target - state.angle));
    if (delta === 0) return;
    state.angle += delta;

    let current = state.angle - spinner.angleAtLastSpin;
    if (Math.abs(current) <= spinner.currentSpinMax) return;
    spinner.currentSpinMax = Math.abs(current);
    while (spinner.currentSpinMax >= TWO_PI) {
      spinner.angleAtLastSpin += current < 0 ? -TWO_PI : TWO_PI;
      current = state.angle - spinner.angleAtLastSpin;
      spinner.currentSpinMax = Math.abs(current);

      state.spins++;
      const bonus = state.spins > state.requiredSpins;
      const cleared = state.spins === state.requiredSpins;
      if (cleared) state.cleared = true;
      const scoreGained = SPINNER_SPIN_SCORE + (bonus ? SPINNER_BONUS_SCORE : 0);
      this.currentScore += scoreGained;
      events.push({
        type: 'spinnerSpin',
        time,
        objectIndex: spinner.spinner.index,
        spins: state.spins,
        requiredSpins: state.requiredSpins,
        cleared,
        bonus,
        scoreGained,
      });
    }

    state.totalRotation = TWO_PI * state.spins + spinner.currentSpinMax;
    state.progress = Math.min(
      1,
      spinnerProgress(state.totalRotation / TWO_PI, state.requiredSpins),
    );
    spinner.history.push({ time, rotation: state.totalRotation });
  }

  private refreshSpinnerRpm(): void {
    const now = this.currentTime;
    for (const spinner of this.activeSpinners) {
      const history = spinner.history;
      const cutoff = now - SPINNER_RPM_WINDOW;
      // Keep one entry at or before the cutoff as the baseline.
      while (history.length >= 2 && history[1]!.time <= cutoff) history.shift();
      const baseline = history[0]!;
      const span = now - Math.max(cutoff, baseline.time);
      const rotation = spinner.state.totalRotation - baseline.rotation;
      spinner.state.rpm = span > 0 ? (rotation / TWO_PI / span) * 60000 : 0;
    }
  }
}

/** Creates the engine for one attempt at `beatmap`. */
export function createGame(beatmap: ProcessedBeatmap, options: GameOptions = {}): Game {
  return new Game(beatmap, options);
}
