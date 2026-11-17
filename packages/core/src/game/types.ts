/**
 * Public data types of the gameplay engine: the frames and inputs it takes,
 * the events it reports and the state it exposes.
 *
 * Everything is plain serialisable data. All times are beatmap time in
 * milliseconds and all positions are osu! pixels on the 512x384 playfield.
 * `objectIndex` is an index into `ProcessedBeatmap.hitObjects`; `eventIndex`
 * is an index into that slider's `Slider.events`.
 */

import type { InputSource, Vec2 } from '../types.ts';
import type { SliderEventKind } from '../objects/types.ts';
import type { AppliedMod } from '../mods.ts';
import type { BaseResult, HitCounts, HitResult, HitStatistics } from '../rules/results.ts';
import type { Grade, RuleSet, ShakeReason } from '../rules/types.ts';

/** The cursor moved to a position. */
export interface CursorMoveInput {
  readonly type: 'move';
  readonly time: number;
  readonly x: number;
  readonly y: number;
}

/** A click source went down: a click at the cursor's current position. */
export interface PressInput {
  readonly type: 'press';
  readonly time: number;
  readonly source: InputSource;
}

/** A click source went up. */
export interface ReleaseInput {
  readonly type: 'release';
  readonly time: number;
  readonly source: InputSource;
}

/** One input event; `framesFromInputs` turns a sequence of them into frames. */
export type GameInput = CursorMoveInput | PressInput | ReleaseInput;

/** The two click sources Auto's inputs alternate between. */
export const AUTO_SOURCES: readonly [InputSource, InputSource] = ['auto1', 'auto2'];

/**
 * What the player does at one moment: the engine's unit of input. A replay
 * frame is one, and so is every key or cursor event of live play.
 *
 * The engine applies a frame's changes in this order: the cursor moves to
 * `position`, then the sources held before but not in `keys` go up (in the
 * order they went down), then the sources in `keys` not held before go down
 * (in their order in `keys`). Each change is evaluated as it is applied.
 */
export interface GameFrame {
  readonly time: number;
  /**
   * The time stamp the frame was recorded with, when that is earlier than
   * `time` (stable replays hold frames that come back in time): a click in
   * the frame is timed by it. Absent: `time`.
   */
  readonly recordedTime?: number;
  /**
   * Where the cursor is, or null when the frame has no cursor sample (only
   * key changes). A position that is not finite is ignored.
   */
  readonly position: Readonly<Vec2> | null;
  /** The click sources held from this frame on. */
  readonly keys: readonly InputSource[];
  /**
   * True for one of the game's updates between two recorded frames (see
   * `framesWithUpdates`) rather than a recorded frame. Some rules judge
   * some things at recorded frames only (`JudgementTiming.recordedFrames`).
   * Absent: a recorded frame.
   */
  readonly betweenFrames?: boolean;
}

export interface GameOptions {
  /**
   * The rules to judge, score and fail by, made for the play's mods (see
   * `createRules`). Default: stable's rules for `mods`.
   */
  readonly rules?: RuleSet;
  /**
   * Active mods, when `rules` is not given; duplicates are ignored. With
   * `rules` they must be the rules' mods (or left out). The speed of DT and
   * the other speed mods is their `speed_change` setting (see `clockRate`).
   * Default: none.
   */
  readonly mods?: readonly AppliedMod[];
  /** Where the cursor is before the first move. Default: the playfield centre. */
  readonly cursor?: Readonly<Vec2>;
}

/**
 * A circle, a whole slider or a spinner received its result. This is what
 * shows a hit300/hit100/hit50/hit0 image and counts towards accuracy.
 *
 * - Circles: emitted when clicked or when the 50 window expires. The object's
 *   hit sound plays when `result` is not 0.
 * - Sliders: emitted when the slider ends (or, if later, when its head is
 *   finally judged). It plays no sound: head, ticks and repeats sound on
 *   their `SliderPointEvent`, the end on `SliderEndEvent`.
 * - Spinners: emitted at the spinner's end time. The object's hit sound plays
 *   when `result` is not 0.
 *
 * With rules that judge at frames (`JudgementTiming`), "at a time" means at
 * the first frame at or after it.
 */
export interface JudgementEvent {
  readonly type: 'judgement';
  readonly time: number;
  readonly objectIndex: number;
  readonly objectKind: 'circle' | 'slider' | 'spinner';
  readonly result: HitResult;
  /**
   * Where to show the result: the circle's stacked position, the end of the
   * slider (`stackedEndPosition`) or the spinner centre.
   */
  readonly position: Readonly<Vec2>;
  /** Points added by this judgement (0 for a miss). */
  readonly scoreGained: number;
  /** Combo after this judgement. */
  readonly combo: number;
  /**
   * For a circle hit by a click: the click's time minus the circle's time
   * (beatmap ms, negative when early). Absent for everything else (a miss,
   * a slider, a spinner).
   */
  readonly hitOffset?: number;
  /** With `hitOffset`: the click's timing result (here the same as `result`). */
  readonly hitResult?: TimingResult;
}

/**
 * One scoring point of a slider (head, tick, repeat or tail) was hit or
 * missed.
 *
 * Sounds: a hit head or repeat plays its `edgeSounds` entry and a hit tick
 * plays the tick sample, all at this event. The tail is silent here: it is
 * judged at `Slider.tailJudgeTime`, up to 36 ms before the slider ends, and
 * the end sound belongs to `SliderEndEvent`.
 */
export interface SliderPointEvent {
  readonly type: 'sliderPoint';
  readonly time: number;
  readonly objectIndex: number;
  readonly eventIndex: number;
  readonly kind: SliderEventKind;
  readonly hit: boolean;
  /** The result the rules gave it (`hit` is whether it counts as hit). */
  readonly result: HitResult;
  /** Stacked position of the scoring point. */
  readonly position: Readonly<Vec2>;
  /**
   * Points added (with stable's rules: 30 for head, repeat and tail, 10 for
   * a tick, 0 when missed).
   */
  readonly scoreGained: number;
  /** Combo after this event. */
  readonly combo: number;
  /**
   * For a head hit by a click: the click's time minus the slider's time
   * (beatmap ms, negative when early). Absent for everything else.
   */
  readonly hitOffset?: number;
  /**
   * With `hitOffset`: the click's timing result by the rules' hit windows,
   * also when the head's own `result` only says it was hit (stable's and
   * lazer's Classic heads).
   */
  readonly hitResult?: TimingResult;
}

/** The timing result of a click that hit: a 300, 100 or 50. */
export type TimingResult = Exclude<BaseResult, 0>;

/**
 * The slider started or stopped being tracked (follow circle shown or hidden,
 * slide sound started or stopped). A slider that ends while tracked emits a
 * final event with `tracking: false`, and so does every tracked slider when
 * the player fails (just before `FailedEvent`).
 */
export interface SliderTrackingEvent {
  readonly type: 'sliderTracking';
  readonly time: number;
  readonly objectIndex: number;
  readonly tracking: boolean;
}

/**
 * The slider reached its `endTime`. Emitted exactly then for every slider,
 * whether or not its `JudgementEvent` comes at the same moment (a head that
 * is still clickable postpones the judgement, never this event).
 *
 * Sounds: when `tailHit`, the slider's end sound (the last `edgeSounds`
 * entry) plays now, as in stable.
 */
export interface SliderEndEvent {
  readonly type: 'sliderEnd';
  readonly time: number;
  readonly objectIndex: number;
  /** Whether the tail scoring point was hit. */
  readonly tailHit: boolean;
  /** Where the slider ends (`stackedEndPosition`). */
  readonly position: Readonly<Vec2>;
}

/**
 * A click landed on the object but was not judged, either because the object
 * is notelocked (`'notelock'`: an earlier circle or slider head is still
 * unjudged) or because the click was far too early (`'early'`). The object
 * should shake.
 */
export interface ShakeEvent {
  readonly type: 'shake';
  readonly time: number;
  readonly objectIndex: number;
  readonly reason: ShakeReason;
}

/** A spinner completed another rotation (stable: another half rotation). */
export interface SpinnerSpinEvent {
  readonly type: 'spinnerSpin';
  readonly time: number;
  readonly objectIndex: number;
  /** Rotations completed so far, including this one (stable: in steps of a half). */
  readonly spins: number;
  /** Rotations at which the spinner shows as cleared. */
  readonly requiredSpins: number;
  /** True when this rotation is the one that reaches `requiredSpins`. */
  readonly cleared: boolean;
  /**
   * True for a bonus rotation (with stable's rules: every second half
   * rotation well beyond the requirement).
   */
  readonly bonus: boolean;
  /** The bonus points the spinner has given so far, as the game's counter shows them (0 unless `bonus`). */
  readonly bonusScore: number;
  /** True for the last bonus rotation the spinner can give (never with stable's rules). */
  readonly bonusMax: boolean;
  /** Points added (with stable's rules: 0 or 100, or 1100 for a bonus rotation). */
  readonly scoreGained: number;
}

/** The combo was reset to 0. Not emitted when the combo was already 0. */
export interface ComboBreakEvent {
  readonly type: 'comboBreak';
  readonly time: number;
  /** The combo that was lost. */
  readonly combo: number;
}

/** Health reached 0 without NF. The engine ignores everything after this. */
export interface FailedEvent {
  readonly type: 'failed';
  readonly time: number;
}

/**
 * Health reached 0 in a play that goes on after failing (lazer's
 * multiplayer, `RuleSet.failEndsPlay`): the play is marked failed, so its grade
 * is F from here on, and everything after this is still judged. Once per play,
 * never together with `FailedEvent`.
 */
export interface MarkedFailedEvent {
  readonly type: 'markedFailed';
  readonly time: number;
}

/** The last object was judged. The engine ignores everything after this. */
export interface CompletedEvent {
  readonly type: 'completed';
  readonly time: number;
}

export type GameEvent =
  | JudgementEvent
  | SliderPointEvent
  | SliderTrackingEvent
  | SliderEndEvent
  | ShakeEvent
  | SpinnerSpinEvent
  | ComboBreakEvent
  | FailedEvent
  | MarkedFailedEvent
  | CompletedEvent;

export interface CircleState {
  readonly kind: 'circle';
  /** Null until judged. */
  readonly result: HitResult | null;
  /** Time of the judgement, null until judged. */
  readonly judgedTime: number | null;
}

export interface SliderState {
  readonly kind: 'slider';
  /** Result of the whole slider, null until it has ended and been judged. */
  readonly result: HitResult | null;
  readonly judgedTime: number | null;
  /**
   * One entry per `Slider.events`: null while pending, true when hit, false
   * when missed.
   */
  readonly points: readonly (boolean | null)[];
  /**
   * Time at which the head was hit or missed, null while pending. When the
   * other points are judged depends on the rules (`SliderRules.pointTiming`).
   */
  readonly headJudgedTime: number | null;
  /**
   * Whether the slider is being tracked right now (follow circle visible).
   */
  readonly tracking: boolean;
}

export interface SpinnerState {
  readonly kind: 'spinner';
  /** Null until the spinner has ended. */
  readonly result: HitResult | null;
  readonly judgedTime: number | null;
  /** Rotations at which the spinner shows as cleared (stable: may be a half). */
  readonly requiredSpins: number;
  /**
   * Signed angle of the spinner in radians (positive = clockwise on screen),
   * as the rules turn it. Use it to rotate the spinner image.
   */
  readonly angle: number;
  /** Counted rotation in radians. Never decreases. */
  readonly totalRotation: number;
  /** Rotations completed, in either direction (stable: in steps of a half). */
  readonly spins: number;
  /** Fraction of the requirement completed, 0 to 1; 1 when nothing is required. */
  readonly progress: number;
  /** True once `spins >= requiredSpins`. */
  readonly cleared: boolean;
  /**
   * Current spinning speed in rotations per minute, averaged over the last
   * `SpinnerRules.rpmWindow` milliseconds. 0 before the spinner starts; after
   * it ends the last value stays.
   */
  readonly rpm: number;
}

/** Per-object gameplay state; same order and length as `ProcessedBeatmap.hitObjects`. */
export type ObjectState = CircleState | SliderState | SpinnerState;

/**
 * A complete copy of the engine's observable state. The 300s, 100s, 50s and
 * misses are taken from `statistics`.
 */
export interface GameSnapshot extends HitCounts {
  /**
   * Time the engine has processed up to; `-Infinity` before the first call
   * (which JSON turns into null). It stops when the game fails or finishes.
   */
  readonly time: number;
  readonly mods: readonly AppliedMod[];
  readonly score: number;
  readonly combo: number;
  readonly maxCombo: number;
  /** Number of judgements per result. */
  readonly statistics: Readonly<HitStatistics>;
  /** 0 to 1; 1 before the first judgement. */
  readonly accuracy: number;
  /** 0 to 1. */
  readonly health: number;
  /** `F` once `markedFailed`. */
  readonly grade: Grade;
  /** The play ended because the player failed. */
  readonly failed: boolean;
  /** The play failed (its grade is F), also when it went on after failing. */
  readonly markedFailed: boolean;
  /** True once every object has been judged. Never true together with `failed`. */
  readonly finished: boolean;
  /** Whether any click source is held. */
  readonly held: boolean;
  readonly cursor: Readonly<Vec2>;
  readonly objects: readonly ObjectState[];
}
