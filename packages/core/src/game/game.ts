/**
 * The gameplay state machine: frames and time go in, judgements and state
 * come out. It knows nothing about rendering, audio or real time.
 *
 * Usage:
 *
 * - Create one `Game` per attempt (retry = a new instance).
 * - Feed what the player does in beatmap time: whole frames with
 *   `applyFrame` (a replay's), or single changes with `moveCursor`, `press`
 *   and `release` (live play); call `advance(now)` as time passes. Calls
 *   must arrive in non-decreasing time order; a time earlier than the
 *   engine's current time is treated as the current time.
 * - Every call returns the events it caused, in order. Things that happen by
 *   themselves (expired hit windows, slider ticks, spinner ends, health
 *   drain, ...) are processed in time order, so the outcome does not depend
 *   on how often `advance` is called or on how large the gaps between calls
 *   are. When the rules judge them at frames, they wait for the next frame;
 *   `endInput` says no frame follows.
 * - Something that happens by itself at time T comes before a frame at T,
 *   or after it when the rule set says `inputsBeforeEvents` (see
 *   `JudgementTiming` for the full order).
 * - A frame is evaluated once, after all its changes and clicks; only the
 *   legacy per-change rules evaluate after every change.
 *
 * All rules work in beatmap time, so the speed mods need nothing here: the
 * caller simply advances beatmap time `clockRate` times faster. Hidden is
 * visual only.
 *
 * Whatever differs between game clients comes from the rule set,
 * `GameOptions.rules` (stable's by default).
 */

import type { InputSource, Vec2 } from '../types.ts';
import { PLAYFIELD_CENTRE } from '../objects/playfield.ts';
import type { ProcessedBeatmap } from '../objects/types.ts';
import { createRules } from '../rules/create.ts';
import { clockRate, normalizeMods } from '../mods.ts';
import type { AppliedMod } from '../mods.ts';
import { hitCounts } from '../rules/results.ts';
import type { HitCounts, HitStatistics } from '../rules/results.ts';
import type { Grade, HitWindows, RuleSet, ScoreProcessor } from '../rules/types.ts';
import { Clicks } from './clicks.ts';
import { Judge } from './judge.ts';
import type { JudgedHealth, MutableObjectState } from './judge.ts';
import { PlayerInput } from './player.ts';
import { SliderPlay } from './sliders.ts';
import { SpinnerPlay } from './spinners.ts';
import { Timeline } from './timeline.ts';
import type {
  GameEvent,
  GameFrame,
  GameInput,
  GameOptions,
  GameSnapshot,
  ObjectState,
} from './types.ts';

/** The intro can be skipped up to this long before the first object (or `preempt`, if longer). */
export const SKIP_LEAD_TIME = 2000;

/**
 * Time the intro can be skipped to: `first object - max(2000, preempt)`, or
 * null for a beatmap without objects.
 */
export function skipTargetTime(beatmap: ProcessedBeatmap): number | null {
  const first = beatmap.hitObjects[0];
  if (!first) return null;
  return first.time - Math.max(SKIP_LEAD_TIME, beatmap.difficulty.preempt);
}

/**
 * Refuses timing that cannot be honoured: what waits for a frame is judged
 * with that frame's cursor and keys, so the frame has to come first.
 */
function checkTiming(rules: RuleSet): void {
  const { scoringPoints, deadlines } = rules.timing;
  if (
    (scoringPoints === 'atNextFrame' || deadlines === 'atNextFrame') &&
    !rules.inputsBeforeEvents
  ) {
    throw new RangeError('Game: judging at the next frame needs inputsBeforeEvents.');
  }
}

/** The rules of a game: the given ones, or stable's for the given mods. */
function rulesOf(options: GameOptions): RuleSet {
  if (!options.rules) return createRules({ client: 'stable', mods: options.mods ?? [] });
  if (
    options.mods &&
    JSON.stringify(normalizeMods(options.mods)) !==
      JSON.stringify(normalizeMods(options.rules.mods))
  ) {
    throw new RangeError('Game: the mods differ from the mods of the rules.');
  }
  return options.rules;
}

export class Game {
  readonly beatmap: ProcessedBeatmap;
  /** Active mods without duplicates, in canonical order (see `normalizeMods`). */
  readonly mods: readonly AppliedMod[];
  /** The rules this game judges, scores and fails by. */
  readonly rules: RuleSet;
  /** Hit windows of circles and slider heads, from the rule set. */
  readonly hitWindows: Readonly<HitWindows>;
  /** Score, combo, statistics, accuracy and grade, kept by the rule set's processor. */
  readonly scoreProcessor: ScoreProcessor;
  /** Health and failing, kept by the rule set's processor (emptied at a recorded fail). */
  readonly healthProcessor: JudgedHealth;
  /**
   * Speed of beatmap time relative to real time (see `clockRate`). For the
   * caller's clock.
   */
  readonly clockRate: number;
  /** Beatmap time the intro can be skipped to; null for a beatmap without objects. */
  readonly skipTime: number | null;

  private readonly inputsBeforeEvents: boolean;
  /**
   * Whether a frame is evaluated once, after all its changes (every rule
   * set but the legacy per-change one; see `RuleSet.inputsBeforeEvents`).
   */
  private readonly wholeFrames: boolean;
  /** Whether `endInput` has been called. */
  private inputEnded = false;
  /**
   * Per-object state. Slider and spinner entries are the very `state`
   * objects of their runtimes, shared by reference on purpose: the runtimes
   * update them in place and `objects` exposes them as a live view.
   */
  private readonly states: MutableObjectState[];
  private readonly player: PlayerInput;
  private readonly judge: Judge;
  private readonly sliders: SliderPlay;
  private readonly spinners: SpinnerPlay;
  private readonly clicks: Clicks;
  private readonly timeline: Timeline;

  constructor(beatmap: ProcessedBeatmap, options: GameOptions = {}) {
    this.beatmap = beatmap;
    this.rules = rulesOf(options);
    this.mods = normalizeMods(this.rules.mods);
    this.clockRate = clockRate(this.mods);
    const evaluation = this.rules.evaluation;
    const gridInterval = evaluation.kind === 'fixedGrid' ? evaluation.interval : null;
    this.inputsBeforeEvents = this.rules.inputsBeforeEvents;
    this.wholeFrames = this.inputsBeforeEvents || evaluation.kind === 'frames';
    checkTiming(this.rules);
    this.hitWindows = this.rules.hitWindows(beatmap.difficulty);
    this.skipTime = skipTargetTime(beatmap);
    this.player = new PlayerInput(options.cursor ?? PLAYFIELD_CENTRE);

    this.states = [];
    this.judge = new Judge(
      this.rules,
      beatmap,
      this.states,
      (time, events) => {
        // Nothing is tracked any more; say so before the game stops talking.
        this.sliders.stopTracking(time, events);
        this.spinners.refreshRpms(this.timeline.time);
      },
      (time, events) => this.failAnimation(time, events),
    );
    this.scoreProcessor = this.judge.scoreProcessor;
    this.healthProcessor = this.judge.healthProcessor;
    this.sliders = new SliderPlay(beatmap, this.rules, this.judge, this.player, gridInterval);
    this.spinners = new SpinnerPlay(beatmap, this.rules, this.judge, this.player, gridInterval);
    for (const object of beatmap.hitObjects) {
      this.states.push(
        this.sliders.runtimes[object.index]?.state ??
          this.spinners.runtimes[object.index]?.state ?? {
            kind: 'circle',
            result: null,
            judgedTime: null,
          },
      );
    }
    this.clicks = new Clicks(
      beatmap,
      this.rules,
      this.hitWindows,
      this.states,
      this.sliders,
      this.judge,
      this.player,
    );
    this.timeline = new Timeline(
      beatmap,
      this.rules,
      this.hitWindows.missAfter,
      this.states,
      this.judge,
      this.sliders,
      this.spinners,
      this.player,
    );
  }

  // ---------------------------------------------------------------- state

  /**
   * Time processed up to; `-Infinity` before the first call. It stops at the
   * moment of failure or of the last judgement.
   */
  get time(): number {
    return this.timeline.time;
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

  /** Number of judgements per result so far (live view, do not modify). */
  get statistics(): Readonly<HitStatistics> {
    return this.scoreProcessor.statistics;
  }

  /** Number of 300s, 100s, 50s and misses so far. */
  get counts(): HitCounts {
    return hitCounts(this.scoreProcessor.statistics);
  }

  /** Grade of the results so far: `F` once the play is marked failed. */
  get grade(): Grade {
    return this.judge.markedFailed ? 'F' : this.scoreProcessor.grade;
  }

  /**
   * The play failed (lazer's rank F), whether that ended it (`failed`) or it went on after
   * failing (`RuleSet.failEndsPlay`).
   */
  get markedFailed(): boolean {
    return this.judge.markedFailed;
  }

  get failed(): boolean {
    return this.judge.failed;
  }

  /** True once every object has been judged. Never true together with `failed`. */
  get finished(): boolean {
    return this.judge.finished;
  }

  /** Whether any click source is held. */
  get held(): boolean {
    return this.player.anyHeld;
  }

  /** The held click sources, in the order they went down. */
  get keys(): readonly InputSource[] {
    return this.player.keys;
  }

  /** Current cursor position (live view, do not modify). */
  get cursor(): Readonly<Vec2> {
    return this.player.cursor;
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
    const statistics = { ...this.scoreProcessor.statistics };
    return {
      time: this.time,
      mods: this.mods.map((mod) =>
        mod.settings ? { acronym: mod.acronym, settings: { ...mod.settings } } : { ...mod },
      ),
      score: this.scoreProcessor.score,
      combo: this.scoreProcessor.combo,
      maxCombo: this.scoreProcessor.maxCombo,
      statistics,
      accuracy: this.accuracy,
      health: this.healthProcessor.value,
      grade: this.grade,
      ...hitCounts(statistics),
      failed: this.failed,
      markedFailed: this.markedFailed,
      finished: this.finished,
      held: this.held,
      cursor: { ...this.player.cursor },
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
  canSkip(time: number = this.time): boolean {
    if (this.judge.ended || this.skipTime === null) return false;
    return Math.max(time, this.time) < this.skipTime;
  }

  /**
   * Skips the intro: moves the engine to `skipTime` and returns it, or returns
   * null (changing nothing) when skipping is not possible at `time`. The
   * caller seeks its clock and audio to the returned time. Nothing is judged
   * or drained before the skip target, so no events result.
   */
  skip(time: number = this.time): number | null {
    if (!this.canSkip(time)) return null;
    this.timeline.jumpTo(this.skipTime!);
    return this.skipTime;
  }

  // --------------------------------------------------------------- inputs

  /**
   * Processes everything that happens by itself up to `time`. Like every call
   * taking a time, it throws a `RangeError` when `time` is NaN.
   */
  advance(time: number): GameEvent[] {
    const now = this.inputTime(time);
    const events: GameEvent[] = [];
    if (this.judge.ended) return events;
    this.timeline.processUntil(now, events);
    this.spinners.refreshRpms(this.time);
    return events;
  }

  /** What the player does at `frame.time` (see `GameFrame`). */
  applyFrame(frame: GameFrame): GameEvent[] {
    const between = frame.betweenFrames === true;
    if (this.wholeFrames) {
      return this.input(
        frame.time,
        (now, events) =>
          this.frameStep(now, frame.position, frame.keys, events, frame.recordedTime),
        between,
      );
    }
    return this.input(
      frame.time,
      (now, events) => {
        if (frame.position !== null) this.moveStep(now, frame.position.x, frame.position.y, events);
        for (const source of this.player.keys) {
          if (this.judge.ended) return;
          if (!frame.keys.includes(source)) this.releaseStep(now, [source], events);
        }
        for (const source of frame.keys) {
          if (this.judge.ended) return;
          this.pressStep(now, source, events);
        }
      },
      between,
    );
  }

  /**
   * The cursor moved to (`x`, `y`) at `time`: a frame with only a cursor
   * sample. A position that is not finite is ignored (the cursor stays where
   * it was); time still advances.
   */
  moveCursor(time: number, x: number, y: number): GameEvent[] {
    return this.applyFrame({ time, position: { x, y }, keys: this.player.keys });
  }

  /**
   * Click source `source` went down at `time`: a click at the cursor's
   * current position. Ignored when that source is already held (key repeat).
   */
  press(time: number, source: InputSource): GameEvent[] {
    return this.applyFrame({ time, position: null, keys: [...this.player.keys, source] });
  }

  /** Click source `source` went up at `time`. Ignored when it is not held. */
  release(time: number, source: InputSource): GameEvent[] {
    return this.applyFrame({
      time,
      position: null,
      keys: this.player.keys.filter((held) => held !== source),
    });
  }

  /**
   * Releases every held click source at `time`, all at once. For the caller
   * to use when key-up events may be lost, e.g. on pause or when the window
   * loses focus.
   */
  releaseAll(time: number): GameEvent[] {
    if (this.wholeFrames) {
      return this.input(time, (now, events) => this.frameStep(now, null, [], events));
    }
    return this.input(time, (now, events) => {
      if (this.player.anyHeld) this.releaseStep(now, this.player.keys, events);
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

  /**
   * No frame follows. With rules that judge at frames, what waits for one
   * is judged at its own time from now on: what is overdue (due by the last
   * frame but held back by `JudgementTiming.maxPointsPerFrame`, or due since)
   * at once, at `time`; the rest as the clock reaches it, up to `time` here.
   * `time` defaults to the engine's current time, which right after the
   * last frame is that frame's time; it is never earlier than that.
   * Returns the events, like `advance(time)`.
   *
   * When the rules know from a replay that the play failed, it fails here,
   * at the last frame (`RuleSet.recordedFail`).
   *
   * Without rules that judge at frames this changes nothing and returns no
   * events; so does every call after the first.
   */
  endInput(time: number = this.time): GameEvent[] {
    const now = this.inputTime(time);
    const events: GameEvent[] = [];
    if (this.inputEnded) return events;
    this.inputEnded = true;
    // A replay that recorded a fail ends at the fail (see `Judge.endInput`).
    this.judge.endInput(this.time, events);
    if (!this.judge.ended) this.sliders.endInput(this.time, events);
    if (!this.timeline.endInput() || this.judge.ended) return events;
    this.timeline.processUntil(now, events);
    this.spinners.refreshRpms(this.time);
    return events;
  }

  // ------------------------------------------------------------ internals

  /**
   * Runs a frame at `time`: what happens by itself up to then (with
   * `inputsBeforeEvents`, only what comes strictly before), then `apply`,
   * then the rest at the same time, then what waits for frames and is due
   * (only rules with `inputsBeforeEvents` have such things; see
   * `checkTiming`). `betweenFrames`: the frame is an update between
   * recorded frames (see `GameFrame.betweenFrames`).
   */
  private input(
    time: number,
    apply: (now: number, events: GameEvent[]) => void,
    betweenFrames = false,
  ): GameEvent[] {
    const now = this.inputTime(time);
    const events: GameEvent[] = [];
    if (this.judge.ended) return events;
    this.timeline.processUntil(now, events, !this.inputsBeforeEvents);
    if (this.judge.ended) return events;
    this.player.beginFrame(now, betweenFrames);
    apply(now, events);
    if (this.inputsBeforeEvents && !this.judge.ended) {
      this.timeline.processUntil(now, events, true);
      this.timeline.runFrameDue(now, events);
      this.spinners.refreshRpms(this.time);
    }
    return events;
  }

  /**
   * After a fail at `time`, the objects that come due within the rule set's
   * `failAnimation` (real time) are judged without input, in time order:
   * circles still unjudged are missed by their deadline, sliders get their
   * result at their end (a miss when the head was never judged, as in play:
   * a slider is judged at its end, not when its head is missed; otherwise
   * from the points judged so far), spinners at theirs.
   */
  private failAnimation(time: number, events: GameEvent[]): void {
    const until = time + this.rules.failAnimation * this.clockRate;
    const due: { time: number; index: number }[] = [];
    for (const object of this.beatmap.hitObjects) {
      if (this.states[object.index]!.result !== null) continue;
      const slider = this.sliders.runtimes[object.index];
      let at: number;
      if (object.kind === 'spinner') at = object.endTime;
      else if (!slider) at = object.time + this.hitWindows.missAfter;
      else at = this.rules.slider.endTime?.(slider.slider) ?? object.endTime;
      if (at <= until) due.push({ time: Math.max(at, time), index: object.index });
    }
    due.sort((a, b) => a.time - b.time || a.index - b.index);
    for (const { time: at, index } of due) {
      const object = this.beatmap.hitObjects[index]!;
      const slider = this.sliders.runtimes[index];
      const spinner = this.spinners.runtimes[index];
      if (slider && this.sliders.isHeadPending(slider)) {
        this.judge.judgeObject(object, 0, at, events);
      } else if (slider) {
        this.sliders.endAfterFail(slider, at, events);
      } else if (spinner) {
        this.judge.judgeObject(object, spinner.model.result(), at, events);
      } else {
        this.judge.judgeObject(object, 0, at, events);
      }
    }
  }

  private inputTime(time: number): number {
    if (Number.isNaN(time)) throw new RangeError('Game: time is NaN');
    return Math.max(time, this.time);
  }

  /**
   * A whole frame: the cursor moves, keys no longer held go up, new ones go
   * down (each a click, in order), then sliders and spinners are evaluated
   * once with the result. `recordedTime`: the frame comes back in time (see
   * `GameFrame.recordedTime`).
   */
  private frameStep(
    now: number,
    position: Readonly<Vec2> | null,
    keys: readonly InputSource[],
    events: GameEvent[],
    recordedTime?: number,
  ): void {
    if (position !== null && Number.isFinite(position.x) && Number.isFinite(position.y)) {
      this.player.moveTo(position.x, position.y);
    }
    for (const source of this.player.keys) {
      if (!keys.includes(source)) this.player.release(source);
    }
    for (const source of keys) {
      if (this.player.isHeld(source)) continue;
      this.player.press(source);
      this.clicks.click(now, source, events, recordedTime);
      if (this.judge.ended) return;
    }
    this.player.commitKeys();
    // A frame that comes back in time: stable plays it at its own stamp, so
    // its clicks are timed by that, but whatever is due was judged at the
    // frame before it. Here it takes its clicks and moves the cursor and the
    // keys; sliders and spinners are evaluated by the next frame that does not
    // come back. (Evaluating them here would put the ball where it is at the
    // latest time against the cursor of an earlier one.) The data cannot tell
    // this from playing sliders at the stamp: no replay of the local sets
    // differs.
    if (recordedTime !== undefined) return;
    this.spinners.updateAll(now, this.player.cursor, this.player.anyHeld, events);
    if (this.judge.ended) return;
    this.sliders.evaluateAll(now, events);
    this.spinners.refreshRpms(this.time);
  }

  // The legacy per-change steps: each change of a frame is evaluated on its own.

  /** The cursor moves: spinners first finish turning towards where it was. */
  private moveStep(now: number, x: number, y: number, events: GameEvent[]): void {
    if (!(Number.isFinite(x) && Number.isFinite(y))) {
      this.spinners.refreshRpms(this.time);
      return;
    }
    this.spinners.updateAll(now, { x, y }, this.player.anyHeld, events);
    if (this.judge.ended) return;
    this.player.moveTo(x, y);
    this.sliders.evaluateAll(now, events);
    this.spinners.refreshRpms(this.time);
  }

  /** `source` goes down: a click. Nothing happens when it is already held. */
  private pressStep(now: number, source: InputSource, events: GameEvent[]): void {
    if (this.player.isHeld(source)) return;
    const wasHeld = this.player.anyHeld;
    this.player.press(source);
    this.player.commitKeys();
    // Rotation only counts while held: measure from where the cursor is now.
    if (!wasHeld) this.spinners.updateAll(now, this.player.cursor, true, events);
    this.clicks.click(now, source, events);
    if (!this.judge.ended) this.sliders.evaluateAll(now, events);
    this.spinners.refreshRpms(this.time);
  }

  /** `sources` (all held) go up. */
  private releaseStep(now: number, sources: readonly InputSource[], events: GameEvent[]): void {
    // Spinners turn up to this moment while the keys still count as held.
    const heldAfter = this.player.keys.some((source) => !sources.includes(source));
    this.spinners.updateAll(now, this.player.cursor, heldAfter, events);
    if (this.judge.ended) return;
    for (const source of sources) this.player.release(source);
    this.player.commitKeys();
    this.sliders.evaluateAll(now, events);
    this.spinners.refreshRpms(this.time);
  }
}

/** Creates the engine for one attempt at `beatmap`. */
export function createGame(beatmap: ProcessedBeatmap, options: GameOptions = {}): Game {
  return new Game(beatmap, options);
}
