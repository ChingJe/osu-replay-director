/**
 * Star ratings and performance points (pp) over IPC: the payloads of the `pp.*` channels of
 * `IpcContract` (see `api.ts`). The main process computes them with osu!'s own difficulty and
 * performance calculators (the `ppy.osu.Game` packages, the same code as osu!lazer and the
 * official osu-tools), run by the .NET helper; nothing here is an approximation of its own.
 *
 * Every payload is plain data. Times are milliseconds of beatmap time (the time of the `.osu`
 * file, before any rate change by DT, NC, HT or a custom speed).
 */

import type { AppliedMod } from './mods.ts';

/**
 * A difficulty of the library: the library id of a listed beatmap set (`BeatmapSetInfo.id`) and
 * the MD5 of one of its difficulties (`DifficultyInfo.md5`, lower-case hex). The main process
 * reads the `.osu` file from that set; renderer code never passes file paths.
 */
export interface BeatmapKey {
  setId: string;
  md5: string;
}

/**
 * Judgement counts of a play, exactly as osu!lazer's `ScoreInfo.Statistics` would hold them for
 * the same play (lazer's `HitResult` names, here in lower camel case; lazer's JSON writes them in
 * snake case, e.g. `large_tick_hit`). Which object yields which result depends on the rules and
 * mods (for example Classic, which every stable replay carries as `CL`), and is lazer's: the
 * helper hands these counts to the calculator unchanged. Every count is a non-negative integer;
 * a result that cannot occur in the play is 0.
 *
 * For a stable replay the counts come from our judging engine playing it, including the actual
 * result of every slider tick and tail (not estimated from the replay header).
 */
export interface ScoreStatistics {
  /** `Great` (300). */
  great: number;
  /** `Ok` (100). */
  ok: number;
  /** `Meh` (50). */
  meh: number;
  /** `Miss`. */
  miss: number;
  /** `LargeTickHit`. */
  largeTickHit: number;
  /** `LargeTickMiss`. */
  largeTickMiss: number;
  /** `SmallTickHit`. */
  smallTickHit: number;
  /** `SmallTickMiss`. */
  smallTickMiss: number;
  /** `SliderTailHit`. */
  sliderTailHit: number;
}

/**
 * The state of a play right after a hit object was judged: one point of the "time → pp" graph.
 */
export interface ScoreSnapshot {
  /** When the judgement happened (ms of beatmap time). Snapshots are in time order (equal times allowed). */
  time: number;
  /**
   * How many hit objects have been fully judged (1 after the first): the difficulty of the
   * beatmap cut after that many objects is what the pp at this point is computed against.
   */
  objects: number;
  /** The highest combo reached so far (not the current combo). */
  maxCombo: number;
  statistics: ScoreStatistics;
}

/** A value at a point in time (ms of beatmap time). */
export interface TimedValue {
  time: number;
  value: number;
}

/**
 * The strain graph of a beatmap: osu!'s difficulty skills report their highest strain in each
 * section of `sectionMs` (400 ms in osu!lazer), starting at `startTime`.
 */
export interface StrainPeaks {
  /** Length of a section, ms of beatmap time. */
  sectionMs: number;
  /** Start of the first section, ms of beatmap time. */
  startTime: number;
  /**
   * The peaks of each skill, one value per section, in section order; all arrays have the same
   * length. Keys are osu!lazer's skill names in lower camel case (`aim`, `aimNoSliders`,
   * `speed`, and `flashlight` when FL is on); a newer calculator may add others, so consumers
   * draw the ones they know and ignore the rest.
   */
  skills: Record<string, number[]>;
}

/** The answer of `pp.difficulty`: a difficulty under a set of mods. */
export interface DifficultyPerformance {
  /** Star rating under the mods. */
  starRating: number;
  /** The beatmap's maximum combo. */
  maxCombo: number;
  /** pp of an SS (every object a 300, full combo) under the mods. */
  ssPp: number;
  /**
   * Star rating of the beatmap cut after each hit object, in object order (`time` is the
   * object's start time): how the difficulty builds up while it is played.
   */
  timedStars: TimedValue[];
  strains: StrainPeaks;
  /** Version of the calculator (the `ppy.osu.Game` package), for display and caching. */
  calculatorVersion: string;
}

/** One point of a play's "time → star rating / pp" graph; see {@link PlayPerformance}. */
export interface PlayPerformancePoint {
  /** The snapshot's time. */
  time: number;
  /** Star rating of the beatmap cut after `objects` hit objects. */
  starRating: number;
  /** pp of the play so far, against that cut beatmap. */
  pp: number;
}

/** The answer of `pp.play`: a play's pp over time, for the snapshots it was given. */
export interface PlayPerformance {
  /** One point per snapshot of the request, in the same order. */
  points: PlayPerformancePoint[];
  /** pp of the last snapshot against the whole beatmap (the play's final pp); 0 for none. */
  finalPp: number;
  /**
   * pp the play would get with full combo: its misses (and slider breaks) turned into 300s, the
   * 100s and 50s kept, over the whole beatmap (osu!'s usual "if FC" figure).
   */
  fcPp: number;
  /** pp of an SS under the same mods. */
  ssPp: number;
  calculatorVersion: string;
}

/** The request of `pp.difficulty`. */
export interface DifficultyPerformanceRequest {
  beatmap: BeatmapKey;
  /** The mods, as a replay or Auto applies them (a stable replay's include `CL`). */
  mods: AppliedMod[];
}

/** The request of `pp.play`. */
export interface PlayPerformanceRequest extends DifficultyPerformanceRequest {
  /** At most 100,000, in time order: no snapshot earlier than the one before (else BAD_REQUEST). */
  snapshots: ScoreSnapshot[];
}

/**
 * Progress of the background computation that fills in `DifficultyInfo.starRating`,
 * `ReplayInfo.starRating` and `ReplayInfo.pp`: first every difficulty's star rating, then every
 * replay's. Sent at most every 250 ms, and once more when a phase ends (`done === total`).
 */
export interface PerformanceProgress {
  phase: 'difficulties' | 'replays';
  done: number;
  total: number;
}
