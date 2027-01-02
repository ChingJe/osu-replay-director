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
 * Where the counts come from:
 * - `pp.play` (the player): our judging engine playing the replay, including the actual result
 *   of every slider tick and tail, for stable replays too.
 * - The library's lists (`ReplayInfo.pp`, the helper's `pp.scores`), which only read the replay
 *   file. A stable replay's header gives `great` = n300, `ok` = n100, `meh` = n50, `miss` =
 *   miss, and every tick and tail field 0: the same as osu!lazer's own import of a stable
 *   score, whose Classic mod makes the calculator ignore those fields and estimate slider breaks
 *   from the total score instead (see `ScoreSnapshot.legacyTotalScore`). A lazer replay gives
 *   the full statistics stored in its file.
 * So a stable replay's pp in the list can differ from `PlayPerformance.finalPp` of the same
 * replay: the list estimates what the engine counts.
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
   * How many hit objects have been fully judged (1 after the first): the pp at this point is
   * computed against osu!'s timed difficulty after that many objects (see `timedStars`).
   */
  objects: number;
  /** The highest combo reached so far (not the current combo). */
  maxCombo: number;
  statistics: ScoreStatistics;
  /**
   * For a stable replay (its mods include `CL` and not `SV2`): stable's total score (ScoreV1) so
   * far, as the header gives it for the whole play. osu!lazer's calculator uses it to estimate
   * the slider breaks of a legacy score; without it the estimate is based on combo only. Absent
   * for lazer plays and Auto.
   */
  legacyTotalScore?: number;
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
   * osu!'s timed star rating after each hit object, in object order (`time` is the object's start
   * time): the whole beatmap's difficulty as it builds up, where an object already sees the few
   * after it, as in lazer's pp counter.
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
  /** osu!'s timed star rating after `objects` hit objects. */
  starRating: number;
  /** pp of the play so far, against that timed difficulty. */
  pp: number;
  /**
   * pp the play would get if it were a full combo from here on, against the whole beatmap: the
   * judgements so far with misses (and slider breaks) turned into 300s, the 100s and 50s kept,
   * and every object not yet judged a perfect hit. It starts at most at the SS pp (below it when
   * the first judgement is a 100 or 50) and never rises, apart from rounding: each 100 and 50
   * lowers it. With every object judged it is `PlayPerformance.fcPp`.
   */
  fcPp: number;
}

/** The answer of `pp.play`: a play's pp over time, for the snapshots it was given. */
export interface PlayPerformance {
  /** One point per snapshot of the request, in the same order. */
  points: PlayPerformancePoint[];
  /**
   * The last point's `pp` (0 when there are no snapshots). For a play that judged every object
   * this is the play's pp. For a failed or unfinished play it is the pp of the part played,
   * against osu!'s timed difficulty where it ended; osu! itself gives failed plays no pp, so
   * screens label it. It can differ from the list's `ReplayInfo.pp` (see `ScoreStatistics`).
   */
  finalPp: number;
  /**
   * pp the play would get with full combo: its misses (and slider breaks) turned into 300s, the
   * 100s and 50s kept (osu!'s usual "if FC" figure), against the same difficulty as `finalPp`
   * (the timed difficulty where a failed play ended).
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
 *
 * The values reach the lists through `library.changed` (`songs` while difficulties are
 * computed, `replays` while replays are): sent at most every 5 seconds while values were added
 * since the last one, and once at the end of each phase, so the renderer rebuilds its index a
 * bounded number of times.
 */
export interface PerformanceProgress {
  phase: 'difficulties' | 'replays';
  done: number;
  total: number;
}
