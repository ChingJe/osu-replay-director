/**
 * The seam between the gameplay engine and the rules of a particular game
 * client (`RuleSet`), and the types both sides share.
 *
 * The engine (`Game`) owns time, frames, object state and events. Whatever
 * differs between osu! stable and osu!lazer (when things are judged, hit
 * windows, which object a click goes to, how sliders are tracked and judged,
 * how spinners turn, scoring, health and failing) is asked of the rule set
 * through these interfaces. A rule set is made for one set of mods (see
 * `createRules`), so none of its functions takes the mods again.
 */

import type {
  HitObject,
  ProcessedBeatmap,
  ProcessedDifficulty,
  Slider,
  SliderEvent,
  Spinner,
} from '../objects/types.ts';
import type { InputSource, RulesClient, Vec2 } from '../types.ts';
import type { AppliedMod } from '../mods.ts';
import type { BaseResult, HitResult, HitStatistics } from './results.ts';

/**
 * `SSH` and `SH` are the silver SS and S shown when Hidden is on. `F` is a play marked failed:
 * the engine's `Game` gives it, the score processors never do (they grade by accuracy).
 */
export type Grade = 'SSH' | 'SS' | 'SH' | 'S' | 'A' | 'B' | 'C' | 'D' | 'F';

/**
 * One-sided hit windows in milliseconds. A hit with timing error `e` earns a
 * result when `|e| < window`; a circle or slider head that is still
 * unjudged `missAfter` after its time is missed.
 */
export interface HitWindows {
  hit300: number;
  hit100: number;
  hit50: number;
  /**
   * A circle or slider head still unjudged this long after its time is
   * missed (when deadlines wait for frames: at the first frame at or after
   * that). At least `hit50`.
   */
  missAfter: number;
}

// ------------------------------------------------------------------ timing

/**
 * When the engine looks at the cursor and keys between frames: whether a
 * slider is tracked, and how far a spinner has turned.
 *
 * - `'fixedGrid'`: at every frame and on a grid of `interval` milliseconds
 *   counted from each slider's and spinner's start, so that results do not
 *   depend on how often the engine is advanced.
 * - `'frames'`: at frames only, as stable does with a replay (every replay
 *   frame is a frame, even when nothing changes).
 *
 * Scheduled scoring points are evaluation points too (see `JudgementTiming`).
 */
export type EvaluationPoints =
  { readonly kind: 'fixedGrid'; readonly interval: number } | { readonly kind: 'frames' };

/**
 * When the game updates while it plays recorded frames (a replay's, or
 * Auto's): what the engine is given to play (see `framesWithUpdates`).
 *
 * - `'frames'`: at the frames only (stable judges replays only there).
 * - `'display'`: also at every display update, `interval` beatmap
 *   milliseconds apart (a rate mod's clock rate included), with the cursor
 *   interpolated between frames and the keys of the frame before (lazer).
 */
export type FrameUpdates =
  { readonly kind: 'frames' } | { readonly kind: 'display'; readonly interval: number };

/**
 * When something scheduled for time T happens:
 *
 * - `'atTime'`: at T itself, with the cursor and keys of the last frame
 *   before it.
 * - `'atNextFrame'`: at the first frame at or after T, with that frame's
 *   cursor and keys, and at that frame's time (stable judges replays only on
 *   their frames). Once `Game.endInput` says no frame follows, everything
 *   happens at its own time again. Only rules with `inputsBeforeEvents` may
 *   use it: otherwise the frame's cursor and keys would not be applied yet.
 */
export type ScheduledTiming = 'atTime' | 'atNextFrame';

/**
 * When the things the engine schedules happen (see `ScheduledTiming`).
 *
 * The two groups may differ (stable before version 20190506 judged its
 * deadlines between frames but its scoring points at frames). The order is
 * then well defined:
 *
 * - Things at their own time run in time order as the clock passes them;
 *   at equal times starts come first, then scoring points, deadlines and
 *   ends. Those at T come before a frame at T, or after it with
 *   `inputsBeforeEvents`.
 * - A frame at T then runs the things waiting for a frame that are due by
 *   T, in the same order, after the things at their own time up to T.
 * - A slider end at its own time first judges, from the tracking at that
 *   moment, the slider's scoring points that are due and still waiting for
 *   a frame; they are not judged again at the frame.
 * - A click at a frame can still reach a circle or slider head whose
 *   deadline waits for that frame; the click comes first.
 */
export interface JudgementTiming {
  /**
   * Things that look at the cursor: slider and spinner starts and the
   * slider scoring points (ticks, repeats, tails).
   */
  readonly scoringPoints: ScheduledTiming;
  /**
   * Deadlines and ends: circles and slider heads missed by their hit window,
   * slider and spinner ends.
   */
  readonly deadlines: ScheduledTiming;
  /**
   * With `scoringPoints: 'atNextFrame'`, at most this many scoring points of
   * one slider are judged at one frame; the rest (and the slider's end) wait
   * for the next frame. `Infinity` for no limit.
   */
  readonly maxPointsPerFrame: number;
  /**
   * With `'atNextFrame'`: judging at recorded frames only (see
   * `RecordedFrameJudging`). Absent: every frame judges what is due by its
   * time, an update between recorded frames as much as a recorded one.
   */
  readonly recordedFrames?: RecordedFrameJudging;
}

/**
 * A client that records a frame at every judgement (lazer from release
 * 2025.530.0) judges its replays where those frames are: the slider
 * scoring points and ends, the deadlines of circles and slider heads, a
 * tail hit early (`SliderPointTiming.earlyFrom`) and the points that waited
 * for the head are judged at recorded frames only, never at the updates
 * between them (`GameFrame.betweenFrames`), which still track sliders and
 * turn spinners. A recorded frame at T judges what is due by
 * `T + tolerance`, as the recorded times are rounded.
 */
export interface RecordedFrameJudging {
  /** How much later than a recorded frame something may be due and still be judged at it (ms). */
  readonly tolerance: number;
}

// ------------------------------------------------------------------ clicks

/** Why a click on an object only shook it. */
export type ShakeReason = 'notelock' | 'early';

/** What the rule set needs to know to decide what a click does. */
export interface ClickContext {
  /**
   * Time of the click: when the player clicked, which is the time stamp of
   * its frame (not when the engine judges it; see `GameFrame.recordedTime`).
   */
  readonly clickedAt: number;
  /** The click source that went down. */
  readonly source: InputSource;
  /** Where the cursor is. */
  readonly cursor: Readonly<Vec2>;
  /** Every object in time order, spinners included (`ProcessedBeatmap.hitObjects`). */
  readonly objects: readonly HitObject[];
  /**
   * Index into `objects` of the earliest circle or slider whose circle or
   * head can still be clicked (`objects.length` when there is none). No
   * circle or slider head before it can.
   */
  readonly firstPending: number;
  /**
   * Index into `objects` of the earliest object that is not finished
   * (`objects.length` when there is none). Every object before it is finished.
   */
  readonly firstUnfinished: number;
  readonly preempt: number;
  readonly hitWindows: Readonly<HitWindows>;
  /**
   * Radius of the circles and slider heads. Whether the cursor is on one
   * (at its `stackedPosition`), and how the boundary counts, is the rule
   * set's decision.
   */
  readonly radius: number;
  /**
   * Whether the circle or slider head can still be clicked: unjudged (and,
   * for a head, see `SliderRules.headAfterEnd`).
   */
  isPending(object: HitObject): boolean;
  /**
   * Whether the object has its final result: a judged circle, a slider
   * whose result is given, an ended spinner.
   */
  isFinished(object: HitObject): boolean;
}

/**
 * What a click does to a circle or slider head.
 *
 * `result` is the timing result; a slider head's own result is
 * `SliderRules.headResult` of it. `missedBefore` lists earlier, still
 * unjudged circles and slider heads that the hit makes miss, in time order;
 * they are judged right before the target, so the hit starts a new combo
 * (lazer misses the objects a hit skips over, and its score and health see
 * those misses first; stable's notelock never misses any).
 */
export type ClickResolution =
  | {
      readonly target: HitObject;
      /** The circle or slider head is judged: hit with `result`, or missed (`result` 0). */
      readonly action: 'hit' | 'miss';
      readonly result: BaseResult;
      readonly missedBefore?: readonly HitObject[];
    }
  | {
      readonly target: HitObject;
      /** The object shakes and stays unjudged; the click is used up. */
      readonly action: 'shake';
      readonly reason: ShakeReason;
      /**
       * True when nothing is shown: the click is used up all the same, but no
       * shake event is made (stable never shakes a slider).
       */
      readonly silent?: boolean;
    };

/** Decides, for one play, which clicks reach the objects. */
export interface ClickFilter {
  /**
   * Whether the click of `source` going down at `time` reaches the objects.
   * Asked of every click, in order. A click that does not still holds its
   * key for sliders and spinners.
   */
  accepts(source: InputSource, time: number): boolean;
}

// ----------------------------------------------------------------- sliders

/** When a slider's tick, repeat or tail is judged. */
export interface SliderPointTiming {
  /**
   * The point is judged from the slider's tracking (by
   * `SliderRules.pointResult`) at this time (see
   * `JudgementTiming.scoringPoints`), unless it was judged before.
   */
  readonly time: number;
  /**
   * From this time on, an evaluation that finds the slider tracked judges
   * the point at once, once every point before it is judged (lazer's tail).
   * Absent: only at `time`.
   */
  readonly earlyFrom?: number;
  /**
   * The point is not judged before the slider's head (lazer); one whose
   * time comes earlier waits and is judged when the head is.
   */
  readonly afterHead?: boolean;
}

/** The cursor and keys at one evaluation of a slider's tracking. */
export interface TrackingSample {
  readonly time: number;
  /**
   * Number of frames applied so far (0 before the first). Samples taken at
   * the same frame share it; samples between frames (on a grid or at a
   * scheduled point) carry the number of the frame before them.
   */
  readonly frame: number;
  readonly cursor: Readonly<Vec2>;
  /** The click sources held, in the order they went down. */
  readonly keys: readonly InputSource[];
  /** The click sources that went down at frame `frame`, in order. */
  readonly pressed: readonly InputSource[];
  /** The click sources held before frame `frame`, in the order they went down. */
  readonly previousKeys: readonly InputSource[];
  /**
   * The sets of held sources before the last two changes of `keys` (a
   * frame that changes several keys is one change), the most recent first:
   * `heldBefore[0]` was held until the last change, `heldBefore[1]` before
   * that. Shorter while there were fewer changes.
   */
  readonly heldBefore: readonly (readonly InputSource[])[];
  /** Whether the slider was tracked at the previous evaluation. */
  readonly tracking: boolean;
  /** Where the ball is at `time` (stacked position). */
  readonly ball: Readonly<Vec2>;
  /** Radius of the slider's circles. */
  readonly radius: number;
}

/**
 * Decides, for one slider in one play, whether the slider is tracked.
 *
 * It may keep state (which key owns the slider, what was held before). It is
 * asked at every evaluation point while the slider is active (and at every
 * frame from when it appears, with `SliderRules.trackBeforeStart`),
 * possibly more than once at the same time (a frame and a scoring point at
 * its time). A
 * frame is evaluated once, after all its changes and clicks; only under the
 * legacy rules that evaluate per change (see `RuleSet.inputsBeforeEvents`)
 * it is asked after every change of a frame, in order.
 */
export interface SliderTracker {
  isTracking(sample: TrackingSample): boolean;
  /**
   * A click landed on the slider's head with `source` (a hit, miss or
   * shake), at a frame that began with `previousKeys` held. It may come
   * before the slider starts, when it is not asked about tracking yet.
   */
  headClicked?(source: InputSource, time: number, previousKeys: readonly InputSource[]): void;
  /**
   * A frame at `time`, which began with `previousKeys` held, between a
   * click on the head and the slider's start. With
   * `SliderRules.trackBeforeStart` it comes after the tracker was asked
   * about the frame's tracking.
   */
  frameBeforeStart?(time: number, previousKeys: readonly InputSource[]): void;
  /**
   * The head received its result: from a click with `source`, or (null)
   * missed by its deadline. Comes after `headClicked` for a click.
   */
  headJudged?(source: InputSource | null): void;
}

/** What decides a slider scoring point's result. */
export interface SliderPointContext {
  readonly slider: Slider;
  readonly point: SliderEvent;
  /** When it is judged. */
  readonly time: number;
  /** Whether the slider is tracked now. */
  readonly tracking: boolean;
  /** When the current tracking began; null when not tracked. */
  readonly trackingSince: number | null;
  /** The head's result, null while it is unjudged. */
  readonly headResult: HitResult | null;
}

/** A head was just judged (see `SliderRules.passedPointsResults`). */
export interface PassedPointsContext {
  readonly slider: Slider;
  /**
   * The points that wait for the head (`SliderPointTiming.afterHead`), are
   * due by `time` and are not judged yet, in the order they are judged.
   */
  readonly points: readonly SliderEvent[];
  readonly headResult: HitResult;
  readonly time: number;
  readonly cursor: Readonly<Vec2>;
  readonly radius: number;
}

/** What `SliderRules.passedPointsResults` decides. */
export interface PassedPointsResolution {
  /** One entry per point: its result, or null to judge it at the next evaluation. */
  readonly results: readonly (HitResult | null)[];
  /** Whether the slider counts as tracked from now on. Absent: unchanged. */
  readonly tracking?: boolean;
}

/** A finished slider, for working out its result. */
export interface SliderJudgementState {
  readonly slider: Slider;
  /** One entry per `slider.events`: its result, or null when not judged (yet). */
  readonly results: readonly (HitResult | null)[];
  /** The click source of the click that judged the head; null when none did. */
  readonly headSource: InputSource | null;
  /**
   * The timing result of the click (or deadline) that judged the head;
   * null while it is not judged.
   */
  readonly headTiming: BaseResult | null;
}

/** How sliders are tracked and judged. */
export interface SliderRules {
  /**
   * The head's result from a click's (or a deadline's) timing result:
   * stable only knows hit or missed, lazer keeps 300, 100 and 50.
   */
  headResult(result: BaseResult): HitResult;
  /** When a tick, repeat or tail (never the head) is judged. */
  pointTiming(slider: Slider, point: SliderEvent): SliderPointTiming;
  /**
   * When the slider ends for judging: its result is given (and its points
   * stop being tracked) at this time. Absent: `slider.endTime`.
   */
  endTime?(slider: Slider): number;
  createTracker(slider: Slider): SliderTracker;
  /**
   * How many radii from the ball the cursor may stray while the slider is
   * tracked (its follow area). Trackers use it, and so does Relax (see
   * `relaxFrames`) to tell whether a key needs to stay held.
   */
  readonly followScale: number;
  /**
   * Where the ball is at `time` for tracking (stacked position). Absent:
   * where it is drawn (`sliderBallPositionAt`).
   */
  ballPosition?(slider: Slider, time: number): Vec2;
  /** Result of a tick, repeat or tail when it is judged. */
  pointResult(context: SliderPointContext): HitResult;
  /**
   * Called when the head is judged, with the points that waited for it
   * (possibly none): their results, one per point, and the tracking the
   * slider's next evaluation starts from (lazer's
   * `PostProcessHeadJudgement`). Points whose entry is null, or every
   * point when it returns null (or is absent), are judged by `pointResult`
   * at the slider's next evaluation (at once when no frame follows).
   */
  passedPointsResults?(context: PassedPointsContext): PassedPointsResolution | null;
  /**
   * What happens to a head still unjudged when its slider ends:
   *
   * - `'clickable'`: it can still be clicked until its deadline, and the
   *   slider's result waits for it (and for the points that wait for the
   *   head); the slider stays active, and tracked, meanwhile.
   * - `'missed'`: the slider gets its result at once, the head counting as
   *   missed; the head can no longer be clicked and is judged missed at its
   *   deadline (stable).
   */
  readonly headAfterEnd: 'clickable' | 'missed';
  /**
   * A slider that stops being tracked misses its tail, by `pointResult`
   * untracked (lazer's Strict Tracking), unless the slider has its result:
   * when a late head decides it, at once; otherwise as Strict Tracking sees
   * the tracking, one update late (the evaluations at one time are one
   * update): at the first update after the one that lost it, from the
   * slider's start on (so a slider lost at its last update before the
   * start, with `trackBeforeStart`, misses its tail at the first update
   * after it). Absent: false.
   */
  readonly missTailWhenTrackingLost?: boolean;
  /**
   * The slider is tracked from when it appears (`preempt` before its
   * time), at every frame, not only from its start: the ball sits at the
   * head until then, and a slider tracked at its start starts with the
   * wider follow area. Nothing is judged before the start. Absent: false.
   */
  readonly trackBeforeStart?: boolean;
  /**
   * Result of the whole slider: once it has ended and its head and points
   * are judged, or at its end (see `headAfterEnd`).
   */
  result(state: SliderJudgementState): HitResult;
}

// ---------------------------------------------------------------- spinners

/** A rotation (in whatever unit the rule set counts; stable: half rotations) a spinner completed. */
export interface SpinnerSpin {
  /** Rotations completed so far, including this one. */
  readonly spins: number;
  /** True when this rotation is the one that reaches the requirement. */
  readonly cleared: boolean;
  /** True for a bonus rotation. */
  readonly bonus: boolean;
  /** What it counts as: `smallBonus` or `largeBonus`. */
  readonly result: HitResult;
  /**
   * What the game's bonus counter shows after this rotation: the bonus
   * points the spinner has given so far. 0 for a rotation that is not a
   * bonus.
   */
  readonly bonusScore: number;
  /** True when this bonus rotation is the last one the spinner can give. */
  readonly bonusMax: boolean;
}

/** The cursor and keys a spinner sees at one evaluation point. */
export interface SpinnerSample {
  readonly time: number;
  /** Where the cursor is from `time` on. */
  readonly cursor: Readonly<Vec2>;
  /** Whether any click source is held from `time` on. */
  readonly held: boolean;
  /**
   * When the sample is a frame: the time of the frame before it (null when
   * there is none). Absent for a sample that is not a frame (a grid point or
   * the spinner's end).
   */
  readonly previousFrameTime?: number | null;
  /**
   * When the sample is a frame: where the cursor was before it (at the
   * frame before). Absent for a sample that is not a frame.
   */
  readonly previousCursor?: Readonly<Vec2>;
}

/**
 * How one spinner turns and what it gives, for one play.
 *
 * The engine calls `start` once at the spinner's start, then `update` at
 * every evaluation point while the spinner is active (every frame up to its
 * end, and every grid point), a last `update` at its end time, then
 * `result`. Times never decrease and never pass the spinner's end: a frame
 * after the end is not passed on. Between two samples, the earlier one's
 * cursor and holding apply. A frame gives one sample, after all its
 * changes; only under the legacy rules that evaluate per change (see
 * `RuleSet.inputsBeforeEvents`) a frame may give one per change, and
 * samples in which neither the cursor nor the holding changed may be left
 * out.
 */
export interface SpinnerModel {
  /** Rotations needed for a 300. */
  readonly requiredSpins: number;
  /** Signed angle in radians for drawing (positive = clockwise on screen). */
  readonly angle: number;
  /** Counted rotation in radians: never decreases. */
  readonly totalRotation: number;
  /** Rotations completed. */
  readonly spins: number;
  /** Fraction of the requirement completed, 0 to 1. */
  readonly progress: number;
  /** True once the requirement is met. */
  readonly cleared: boolean;
  /**
   * The spinner starts: the cursor and holding at its start (or at the
   * frame that starts it). Returns the rotations completed, like `update`.
   */
  start(sample: SpinnerSample): readonly SpinnerSpin[];
  /**
   * Turns the spinner up to `sample.time` and takes the new cursor and
   * holding. Returns the rotations completed, in order.
   */
  update(sample: SpinnerSample): readonly SpinnerSpin[];
  result(): BaseResult;
}

/** How spinners turn and are judged. */
export interface SpinnerRules {
  createModel(spinner: Spinner, difficulty: ProcessedDifficulty): SpinnerModel;
  /**
   * Length (ms) of the window the RPM display averages over, counted from when the spinner
   * appears: the counter of the client these rules are of.
   */
  readonly rpmWindow: number;
}

// -------------------------------------------------------- score and health

/** Something that was judged, as scoring and health see it. */
export type Judgement =
  /** A circle, a whole slider or a spinner received its result. */
  | { readonly type: 'object'; readonly object: HitObject; readonly result: HitResult }
  /** A slider's head, tick, repeat or tail was judged. */
  | {
      readonly type: 'sliderPoint';
      readonly slider: Slider;
      readonly point: SliderEvent;
      readonly result: HitResult;
    }
  /** A spinner completed its `spins`-th rotation. */
  | {
      readonly type: 'spinnerSpin';
      readonly spinner: Spinner;
      readonly spins: number;
      readonly bonus: boolean;
      readonly result: HitResult;
    };

/** What a judgement did to the score. */
export interface ScoreChange {
  /** Points added. */
  readonly scoreGained: number;
  /** The combo this judgement broke; 0 when it kept the combo or there was none. */
  readonly comboLost: number;
}

/**
 * Score, combo, statistics, accuracy and grade of a play: the points of
 * every judgement (ScoreV1, ScoreV2, lazer's standardised scoring), which
 * judgements count towards the combo or break it, accuracy and grades.
 */
export interface ScoreProcessor {
  readonly score: number;
  readonly combo: number;
  readonly maxCombo: number;
  /** Number of judgements per result (live view, do not modify). */
  readonly statistics: Readonly<HitStatistics>;
  /** 0 to 1; 1 before the first judgement. */
  readonly accuracy: number;
  /** By accuracy and misses: never `F`, which is the game's (`Game.grade`). */
  readonly grade: Grade;
  /** Scores a judgement, in the order the engine makes them. */
  apply(judgement: Judgement): ScoreChange;
}

/**
 * The health bar and failing: the gains and losses of every judgement,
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

// ---------------------------------------------------------------- rule set

/**
 * The rules of one game client for one set of mods. Everything here is a
 * pure function of its arguments, apart from the trackers, models and
 * processors it creates (one per object or play).
 */
export interface RuleSet {
  readonly client: RulesClient;
  /** The mods the rules are made for, without duplicates and in canonical order. */
  readonly mods: readonly AppliedMod[];
  /** When sliders and spinners are evaluated between scheduled things. */
  readonly evaluation: EvaluationPoints;
  /** When the game updates between recorded frames. */
  readonly updates: FrameUpdates;
  /**
   * Order at equal times: true processes a whole frame (cursor and key
   * changes) before the things scheduled for the same millisecond, false
   * after them.
   *
   * It also says how a frame is evaluated. A frame moves the cursor, lets go
   * of keys, presses keys (each press a click), then evaluates sliders and
   * spinners once, with the frame's final cursor and keys. Only the legacy
   * combination of `false` with a `'fixedGrid'` evaluation evaluates after
   * every change of a frame instead (as single inputs one by one would).
   */
  readonly inputsBeforeEvents: boolean;
  readonly timing: JudgementTiming;
  /**
   * How long (real milliseconds: the beatmap's clock runs the mods' clock
   * rate times as far) the clock keeps running after the player fails,
   * during which the objects that come due are missed (stable goes on
   * judging through its fail animation). 0: nothing is judged after a fail.
   */
  readonly failAnimation: number;
  /**
   * Whether the play failed, as a replay records it, or null when it does
   * not. When known, health no longer decides: the play fails when its input
   * ends (`Game.endInput`), at the last frame, and never before; otherwise
   * it does not fail at all. See `RulesOptions.recordedFail`.
   */
  readonly recordedFail: boolean | null;
  /**
   * Whether a fail ends the play. False: when health says the player fails,
   * the play is only marked failed (grade F; `GameEvent` `markedFailed`) and
   * goes on, every judgement after it counting (lazer's multiplayer).
   */
  readonly failEndsPlay: boolean;
  /** Hit windows of circles and slider heads for the beatmap's OD. */
  hitWindows(difficulty: ProcessedDifficulty): HitWindows;
  /**
   * What a click does, or null when it does nothing: which object a click
   * goes to (stable's notelock, lazer's hit policies), how early a click may
   * be before it counts as a miss, and whether earlier objects are missed.
   */
  resolveClick(context: ClickContext): ClickResolution | null;
  /**
   * Which clicks reach the objects at all, for one play (lazer's Alternate
   * and Single Tap block some). Absent: every click does.
   */
  createClickFilter?(beatmap: ProcessedBeatmap, hitWindows: Readonly<HitWindows>): ClickFilter;
  readonly slider: SliderRules;
  readonly spinner: SpinnerRules;
  createScoreProcessor(beatmap: ProcessedBeatmap): ScoreProcessor;
  /**
   * Lazer's rules only: a score processor that counts a play of any release as today's game and
   * the website do, with the newest mod multipliers, rounded before and after them.
   */
  createNewestScoreProcessor?(beatmap: ProcessedBeatmap): ScoreProcessor;
  createHealthProcessor(beatmap: ProcessedBeatmap): HealthProcessor;
}
