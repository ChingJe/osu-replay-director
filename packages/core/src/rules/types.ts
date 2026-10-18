/**
 * The seam between the gameplay engine and the rules of a particular game
 * client (`RuleSet`), and the result types both sides share.
 *
 * The engine (`Game`) owns time, inputs, object state and events. Whatever
 * differs between osu! stable and osu!lazer (hit windows, which object a
 * click goes to, how a slider or spinner is judged, scoring, health and
 * failing) is asked of the rule set through these interfaces.
 */

import type {
  HitObject,
  ProcessedBeatmap,
  ProcessedDifficulty,
  Slider,
  SliderEvent,
  Spinner,
} from '../objects/types.ts';
import type { AppliedMod } from './mods.ts';

/** Result of a circle, a whole slider or a spinner. 0 is a miss. */
export type HitResult = 300 | 100 | 50 | 0;

export interface HitCounts {
  count300: number;
  count100: number;
  count50: number;
  countMiss: number;
}

/** `SSH` and `SH` are the silver SS and S shown when Hidden is on. */
export type Grade = 'SSH' | 'SS' | 'SH' | 'S' | 'A' | 'B' | 'C' | 'D';

/**
 * One-sided hit windows in milliseconds. A hit with timing error `e` earns a
 * result when `|e| < window`; a circle or slider head that is still
 * unjudged `hit50` after its time is missed.
 *
 * Varies between rule sets: the formulas from OD (stable truncates or
 * rounds differently from lazer) and how mods such as HR, EZ and the speed
 * mods change them.
 */
export interface HitWindows {
  hit300: number;
  hit100: number;
  hit50: number;
}

/** Why a click on an object only shook it. */
export type ShakeReason = 'notelock' | 'early';

/**
 * What the rule set needs to know to decide what a click does.
 *
 * `targets` (circles and sliders, sorted by time) and `first`, the index of
 * the earliest one whose circle or head is unjudged (`targets.length` when
 * there is none), are maintained by the engine: every target before `first`
 * is judged.
 */
export interface ClickContext {
  /** Time of the click. */
  readonly time: number;
  /** Circles and sliders in time order: the objects a click can land on. */
  readonly targets: readonly HitObject[];
  readonly first: number;
  readonly preempt: number;
  readonly hitWindows: Readonly<HitWindows>;
  /** Whether the cursor is on the circle or slider head. */
  isUnderCursor(object: HitObject): boolean;
  /** Whether the circle or slider head is still unjudged. */
  isPending(object: HitObject): boolean;
}

/**
 * What a click does to a circle or slider head.
 *
 * `missedBefore` lists earlier, still unjudged targets that the click
 * judges as missed before its own target, in time order (lazer misses the
 * objects a hit skips over; stable's notelock never does). The engine
 * judges them first, at the click's time.
 */
export type ClickResolution =
  | {
      readonly target: HitObject;
      /** The circle or slider head is judged: hit with `result`, or missed (`result` 0). */
      readonly action: 'hit' | 'miss';
      readonly result: HitResult;
      readonly missedBefore?: readonly HitObject[];
    }
  | {
      readonly target: HitObject;
      /** The object shakes and stays unjudged. */
      readonly action: 'shake';
      readonly reason: ShakeReason;
    };

/** A finished slider, for working out its result. */
export interface SliderJudgementState {
  readonly slider: Slider;
  /** One entry per `slider.events`: true when hit, false when missed. */
  readonly points: readonly (boolean | null)[];
}

/**
 * How much a spinner asks for and what it gives.
 *
 * Varies between rule sets: the rotations per second from OD, the result
 * thresholds and from which rotation on spins earn bonus points.
 */
export interface SpinnerRequirement {
  /** Full rotations needed for a 300. */
  readonly requiredSpins: number;
  /** Result of a spinner that ends with `progress` of the required rotations (may exceed 1). */
  result(progress: number): HitResult;
  /** Whether the `spins`-th full rotation (1-based) is a bonus rotation. */
  isBonusSpin(spins: number): boolean;
}

/** Something that was judged, as scoring and health see it. */
export type Judgement =
  /** A circle, a whole slider or a spinner received its result. */
  | { readonly type: 'object'; readonly object: HitObject; readonly result: HitResult }
  /** A slider's head, tick, repeat or tail was hit or missed. */
  | {
      readonly type: 'sliderPoint';
      readonly slider: Slider;
      readonly point: SliderEvent;
      readonly hit: boolean;
    }
  /** A spinner completed its `spins`-th full rotation. */
  | {
      readonly type: 'spinnerSpin';
      readonly spinner: Spinner;
      readonly spins: number;
      readonly bonus: boolean;
    };

/** What a judgement did to the score. */
export interface ScoreChange {
  /** Points added. */
  readonly scoreGained: number;
  /** The combo this judgement broke; 0 when it kept the combo or there was none. */
  readonly comboLost: number;
}

/**
 * Score, combo, hit counts, accuracy and grade of a play.
 *
 * Varies between rule sets: the points of every judgement (ScoreV1,
 * ScoreV2, lazer's standardised scoring), which judgements count towards
 * the combo or break it (e.g. a missed slider tail), accuracy and grades.
 */
export interface ScoreProcessor {
  readonly score: number;
  readonly combo: number;
  readonly maxCombo: number;
  /** Number of 300s, 100s, 50s and misses (live view, do not modify). */
  readonly counts: Readonly<HitCounts>;
  /** 0 to 1; 1 before the first judgement. */
  readonly accuracy: number;
  readonly grade: Grade;
  /** Scores a judgement, in the order the engine makes them. */
  apply(judgement: Judgement): ScoreChange;
}

/**
 * The health bar and failing.
 *
 * Varies between rule sets: the gains and losses of every judgement,
 * passive drain, and when the player fails (NF never, SD and PF on a miss).
 * Health is expected not to depend on how often the engine advances.
 */
export interface HealthProcessor {
  /** 0 to 1. */
  readonly value: number;
  /**
   * Applies a judgement made at `time`. Returns true when the player fails
   * because of it.
   */
  apply(judgement: Judgement, time: number): boolean;
  /**
   * Drains up to `time`. Returns null, or the time the player fails when
   * health runs out on the way: never before `notBefore` (the engine's
   * clock) nor after `time`.
   */
  drainTo(time: number, notBefore: number): number | null;
}

/**
 * When the engine looks at the cursor and keys between inputs: whether a
 * slider is tracked, and how far a spinner has turned.
 *
 * - `'fixedGrid'`: at every input and on a grid of `interval` milliseconds
 *   counted from each slider's and spinner's start, so that results do not
 *   depend on how often the engine is advanced.
 * - `'inputTimes'`: at every input only, as stable does with a replay's
 *   frames (a frame becomes a move input even when the cursor stays put).
 *
 * Scoring points and object ends are evaluated at their own times either way.
 */
export type EvaluationPoints =
  { readonly kind: 'fixedGrid'; readonly interval: number } | { readonly kind: 'inputTimes' };

/**
 * The rules of one game client. Everything here is a pure function of its
 * arguments, apart from the processors it creates (one per play).
 */
export interface RuleSet {
  readonly id: 'stable' | 'lazer';
  /** When sliders and spinners are evaluated between scheduled events. */
  readonly evaluation: EvaluationPoints;
  /**
   * Order at equal times: true processes an input before the things that
   * happen by themselves at the same millisecond (deadlines, scoring points,
   * ends), false after them.
   */
  readonly inputsBeforeEvents: boolean;
  /** Hit windows of circles and slider heads for the beatmap's OD and the mods. */
  hitWindows(difficulty: ProcessedDifficulty, mods: readonly AppliedMod[]): HitWindows;
  /**
   * What a click does, or null when it does nothing. Varies between rule
   * sets: which object a click goes to (stable's notelock, lazer's hit
   * policies), how early a click may be before it counts as a miss, and
   * whether earlier objects are missed.
   */
  resolveClick(context: ClickContext): ClickResolution | null;
  /**
   * Result of a finished slider from its scoring points. Varies between
   * rule sets: stable counts the points hit; lazer judges by the head (and
   * the tail and ticks only in some modes).
   */
  sliderResult(state: SliderJudgementState): HitResult;
  /** What a spinner of `durationMs` asks for. */
  spinnerRequirement(
    difficulty: ProcessedDifficulty,
    durationMs: number,
    mods: readonly AppliedMod[],
  ): SpinnerRequirement;
  createScoreProcessor(beatmap: ProcessedBeatmap, mods: readonly AppliedMod[]): ScoreProcessor;
  createHealthProcessor(beatmap: ProcessedBeatmap, mods: readonly AppliedMod[]): HealthProcessor;
}
