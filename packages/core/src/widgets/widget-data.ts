/**
 * What the information elements (pp, stars, BPM, strain graph, leaderboard, player info, health,
 * progress) show, as data. In the code a "widget" is one of these data feeds: the values the
 * info elements' style packs read, not something that draws. Everything a widget supplies for
 * a frame comes from {@link widgetFrameAt}: a pure function of what is known about the play
 * before it is drawn (`WidgetSources`), the engine's values at that instant (`LiveValues`) and
 * the beatmap time. The player and the export call it the same way, so a widget looks the same
 * in the preview and in the video, and moving to any time shows exactly what playing up to it
 * would.
 *
 * Times are beatmap ms unless named otherwise.
 */

import type { OsuScore, OsuUser } from '../api-osu.ts';
import type {
  DifficultyPerformance,
  PlayPerformance,
  ScoreSnapshot,
  TimedValue,
} from '../api-performance.ts';
import type { TimingPoint } from '../beatmap/types.ts';
import type { GameEvent } from '../game/types.ts';
import type { ProcessedBeatmap } from '../objects/types.ts';
import type { ReplayGrade } from '../api-library.ts';
import type { AvatarRef } from '../asset-refs.ts';
import { playableLength } from '../game/playback.ts';
import { replayGradeOf } from '../grades.ts';
import type { AppliedMod } from '../mods.ts';
import type { Grade } from '../rules/types.ts';
import type { TextValues } from '../text-template.ts';
import type { RulesClient } from '../types.ts';
import { boardViewKey } from './board-query.ts';
import type { BoardQuery } from './board-query.ts';
import type { BoardRows, RowId } from './board-rows.ts';
import type { LocalRow } from './local-rows.ts';
import type { FramedPicture } from '../styles/player-overrides.ts';
import { liveLeaderboard } from './leaderboard.ts';
import type { LeaderboardSize } from './leaderboard-size.ts';
import { lastAtOrBefore } from './timed.ts';
import { judgementSnapshots } from './snapshots.ts';

/** How the live leaderboard ranks the player among the website's scores. */
export type LeaderboardOrder = 'pp' | 'score';

/** The website's leaderboard as the widget uses it (from `osuApi.leaderboard`). */
export interface LeaderboardSource {
  /**
   * The website's scores, best first. The player's own score on the website, if listed, stays
   * (the live row is added beside it, as the reference videos show).
   */
  scores: OsuScore[];
  /**
   * The lowest score of every request behind `scores` that came back full, so that more scores
   * may exist below it (the website gives at most `LEADERBOARD_SIZE` per request); empty when
   * every request came back short. With `size`, it tells whether the board came back full: when
   * it did, a play below every row of the board has no known place.
   */
  limits?: OsuScore[];
  /**
   * How many of `scores` the board lists: the first `size` as the API gave them (that is, by
   * score), which are then sorted by `order`. `LEADERBOARD_SIZE` when absent.
   */
  size?: LeaderboardSize;
  /**
   * `pp` (default): the player's live pp against the scores' pp, comparable between stable and
   * lazer scores. `score`: the live score against the scores of the play's own client: for a
   * stable play the `legacyTotalScore` (scores set only in lazer have none and are left out), for
   * a lazer play the `totalScore` (standardised).
   */
  order: LeaderboardOrder;
  /**
   * What the mods filter names (the `leaderboard.filter` value): the combinations joined by
   * ", ", empty for the global leaderboard; empty when absent.
   */
  filter?: string;
  /**
   * The value (in `order`'s units) from which the play's place is known although the board came
   * back full: set when the play's own uploaded score was the last one listed and was taken off
   * the board. The play is that score, so a value from there up is above every score the board did
   * not list (those are below the one taken off); a tie with the last row does not leave the
   * place unknown for the play itself. Absent: the board kept every score.
   */
  knownFrom?: number;
  /**
   * The website's scores the board left off because they are the play itself (see `knownFrom`):
   * a leaderboard clip can list them again. Absent: none was left off.
   */
  taken?: OsuScore[];
  /**
   * The rows the clip this board is for changed (see `BoardRows`): which rows are listed, what
   * they show and the rows it added, all ranked by what they show. Absent: the board as the
   * website gives it.
   */
  rows?: BoardRows;
  /**
   * The library's replays the board lists beside the website's scores (a leaderboard that takes
   * its scores from Local or Both), already limited to the mods filter of the board; absent: none.
   * The replay being shown is not among them.
   */
  local?: readonly LocalRow[];
  /**
   * The website has no board: its rows are the clip's own, and without one of them the play has no
   * rank. Absent: there is a board.
   */
  noBoard?: true;
  /**
   * The website players the play already knows, by {@link playerNameKey} of their name: the
   * play's own player and the players of the scores loaded for it. A library replay named like one
   * of them shows their picture. Absent: none is known.
   */
  players?: ReadonlyMap<string, number>;
}

/**
 * The leaderboard the query names: the website's scores ranked as the query says, which every
 * clip that shows the play's place asks for with its own query. The same query gives the same
 * object while the scores are the same; null without a leaderboard (no API, a beatmap that is not
 * ranked, the answers not in yet). A query with ticked rows of the clip's own has a board of those
 * where the website has none.
 */
export type BoardLookup = (query: Readonly<BoardQuery>) => LeaderboardSource | null;

/** What is known about the play before it is drawn; fixed for the whole playback. */
export interface WidgetSources {
  client: RulesClient;
  mods: AppliedMod[];
  /** Beatmap ms per real ms. */
  clockRate: number;
  /** Start of the first object and end of the last (progress runs between them). */
  firstObjectTime: number;
  lastObjectEnd: number;
  /** Where the playback starts (the intro before the first object). */
  introStart: number;
  /**
   * The beatmap's tempo: the BPM of each uninherited timing point from its time on, in time
   * order, before any rate change (the widget shows `bpm × clockRate`).
   */
  bpm: TimedValue[];
  /** `pp.difficulty` for the play's mods; null until known, or when it cannot be computed. */
  difficulty: DifficultyPerformance | null;
  /**
   * `pp.play` for the play's snapshots (see `scoreSnapshots`); null as `difficulty`. Its
   * `points` are in time order.
   */
  performance: PlayPerformance | null;
  /** The difficulty's online leaderboards, one for each query a clip asks (see {@link BoardLookup}). */
  boards: BoardLookup;
  /**
   * The player's profile (the online part of the player info); null without the API, for Auto,
   * or when not found.
   */
  player: OsuUser | null;
  /** The player's name as the replay names it ("Auto" for Auto). */
  playerName: string;
  /**
   * The profile pictures of the leaderboard's players and the player, each player once
   * (`osuApi.pictures`; an export's are its job's, `ExportLook.avatars`). A player not listed has
   * none: the widgets draw their initial. Empty without the API.
   */
  avatars: AvatarRef[];
  /**
   * The values of the text tokens fixed for the play (the song's artist and title, the
   * difficulty, its creator, the player, the mods), for the text the user adds; absent when not
   * known.
   */
  playText?: TextValues;
  /**
   * The library's names of the skins by id: what `{skin}` writes for the skin drawn at the moment
   * of the text (`HudState.skinId`); absent when not known (the text then writes `playText.skin`).
   */
  skinNames?: ReadonlyMap<string, string>;
  /**
   * When the play was marked failed (its grade is F): where the player failed, whether the
   * play stopped there or went on (lazer's multiplayer); null when it did not fail. The pp and
   * the stars stop here, since the website gives a failed play none.
   */
  markedFailTime: number | null;
  /**
   * When the play's slider breaks happened (beatmap ms, in time order), as the time line marks
   * them: the combo broke with no missed object at that moment, up to the fail. The count of the
   * whole play is the length; the count so far is {@link sliderBreaksAt}.
   */
  sliderBreakTimes: readonly number[];
}

/** The engine's values at the frame's time (the session's HUD state). */
export interface LiveValues {
  score: number;
  /** 0–1. */
  accuracy: number;
  combo: number;
  maxCombo: number;
  /** The misses so far. */
  misses: number;
  /** 0–1. */
  health: number;
  /** The grade so far, by the play's rules. */
  grade: Grade;
}

/** One row of the live leaderboard. */
export interface LeaderboardRow {
  /**
   * 1-based, after the player's live row is placed. null for the live row when its place is not
   * known: it is below every score the website gave and more scores may rank above it, or `alone`.
   */
  rank: number | null;
  username: string;
  /**
   * The name the score's own source gives its player, whatever was typed for the row. Absent for
   * the live row and a row the clip added.
   */
  playerName?: string;
  /** null for the live row of Auto. */
  userId: number | null;
  pp: number | null;
  /** In the leaderboard's `order` units. */
  score: number;
  /**
   * The score's total, whatever the order: stable's score for a stable play, the standardised
   * total for a lazer play; the live row's is the play's score so far. null for a website score
   * set only in lazer that a stable play is shown against (it has no stable score).
   */
  total: number | null;
  /** 0–1. */
  accuracy: number;
  maxCombo: number;
  misses: number;
  mods: string[];
  /**
   * The acronyms among `mods` that are set to a rate of their own (`DT(1.3x)`): the row writes
   * only the acronym, and a skin's icon would hide the rate, so those mods have none. Absent: none.
   */
  rateMods?: string[];
  /** The clock rate the mods run at when it is one of their own (`rateMods`). Absent: the usual one. */
  rate?: number;
  /** The website's grade of the score; the live row's grade so far (`F` once it failed). */
  grade: ReplayGrade;
  /** The live row of the play being shown. */
  live: boolean;
  /** The live row where there is no board and no other row: no unseen score is above it. Absent: it is not. */
  alone?: true;
  /** What names the row inside its board; the live row has none. */
  id?: RowId;
  /**
   * The website player whose picture a row without a `userId` of its own shows: a library replay
   * whose name is a player the play already knows (see `LeaderboardSource.players`). Absent: none.
   */
  pictureOf?: number;
  /**
   * What the clip typed for the row's name and picture: a row of the player follows the clip's
   * Player values for what was not typed here.
   */
  typed?: { name: boolean; avatar: FramedPicture | undefined };
}

/** What every information widget shows at one instant. */
export interface WidgetFrame {
  time: number;
  progress: {
    /** 0–1 from the first object to the end of the last; 0 before, 1 after. */
    fraction: number;
    /** Real time (beatmap time / clock rate) since the first object, and in all, ms. */
    elapsedMs: number;
    totalMs: number;
    /** Before the first object. */
    intro: boolean;
  };
  /** The tempo at `time` as heard (BPM × clock rate); null without timing points. */
  bpm: number | null;
  /**
   * The star rating so far: `PlayPerformance.points` up to `time` (the last one at or before),
   * else `DifficultyPerformance.timedStars`; null when neither is known.
   */
  stars: number | null;
  pp: {
    /** The play's pp so far (the last point at or before `time`; 0 before the first). */
    current: number | null;
    /** `PlayPerformance.fcPp` and `ssPp`, fixed for the play. */
    fc: number | null;
    ss: number | null;
    /**
     * The FC pp so far: the last point's `fcPp` at or before `time`, the SS pp before the first
     * point; it stops where the play is marked failed. null without `performance`.
     */
    fcNow: number | null;
  };
  /** 0–1, the engine's. */
  health: number;
  /**
   * Where `time` is on the strain graph, 0–1 of its width (null without `difficulty`); the graph
   * itself is `difficulty.strains`.
   */
  strainPosition: number | null;
  /** The play's grade so far (`F` once the engine marks the play failed). */
  grade: ReplayGrade;
  /**
   * The live leaderboard of the board `query` names, with the play's row placed; null without
   * one. `liveRank` is null where the play's place is not known (below the scores the website
   * gave of a leaderboard that has more). The answer for a query is made once for the frame.
   */
  board(query: Readonly<BoardQuery>): LiveBoard | null;
}

/** A leaderboard with the live row placed. */
export interface LiveBoard {
  rows: LeaderboardRow[];
  liveRank: number | null;
}

/**
 * Everything the information widgets show at beatmap time `time`. Pure; cheap enough to call
 * every frame (binary searches over the sources).
 *
 * The pp and the stars stop where the play is marked failed, and progress runs on with the
 * clock. The grade is the engine's (`live.grade`), which is F from where the play is marked failed.
 */
export function widgetFrameAt(sources: WidgetSources, live: LiveValues, time: number): WidgetFrame {
  const judged = judgedTime(sources.markedFailTime, time);
  const { performance, difficulty } = sources;
  const currentPp = ppAt(sources, time);
  const grade = replayGradeOf(live.grade);
  const boards = new Map<string, LiveBoard | null>();
  return {
    time,
    progress: progressAt(sources, time),
    bpm: bpmAt(sources, time),
    stars: starsAt(sources, judged),
    pp: {
      current: currentPp,
      fc: performance?.fcPp ?? null,
      ss: performance?.ssPp ?? difficulty?.ssPp ?? null,
      fcNow: fcNowAt(sources, time),
    },
    health: live.health,
    grade,
    strainPosition: difficulty === null ? null : strainPositionAt(difficulty, time),
    board: (query) => {
      const key = boardViewKey(query);
      if (boards.has(key)) return boards.get(key)!;
      const source = sources.boards(query);
      const board =
        source === null ? null : liveLeaderboard(source, sources, live, currentPp, grade);
      boards.set(key, board);
      return board;
    },
  };
}

/**
 * The time up to which the play counts as judged at `time`: `time` itself, and where the play is
 * marked failed (`failedAt`) no later than that. The pp, FC pp and stars freeze there; every
 * reader of them (the widgets and the `transition()` tracks) uses this one rule.
 */
export function judgedTime(failedAt: number | null, time: number): number {
  return failedAt !== null && time >= failedAt ? failedAt : time;
}

/** How many of the play's slider breaks (`sliderBreakTimes`) have happened by `time`. */
export function sliderBreaksAt(
  sources: Pick<WidgetSources, 'sliderBreakTimes'>,
  time: number,
): number {
  let count = 0;
  for (const at of sources.sliderBreakTimes) if (at <= time) count++;
  return count;
}

/** Whether the play is marked failed by `time` (the pp and the stars freeze there, see {@link judgedTime}). */
export function hasFailedBy(sources: Pick<WidgetSources, 'markedFailTime'>, time: number): boolean {
  return sources.markedFailTime !== null && time >= sources.markedFailTime;
}

/** The play's pp before its first point. */
export const PP_BEFORE_FIRST_POINT = 0;

/** The play's FC pp before its first point: that of a perfect play. */
export function fcNowBeforeFirstPoint(performance: PlayPerformance): number {
  return performance.ssPp;
}

/**
 * The play's pp at `time`: that of the last point at or before it ({@link PP_BEFORE_FIRST_POINT}
 * before the first); null when the pp is not known. It stops where the play is marked failed.
 */
export function ppAt(sources: WidgetSources, time: number): number | null {
  const { performance } = sources;
  if (performance === null) return null;
  const judged = judgedTime(sources.markedFailTime, time);
  return lastAtOrBefore(performance.points, judged)?.pp ?? PP_BEFORE_FIRST_POINT;
}

/**
 * The play's FC pp at `time`: that of the last point at or before it, the play's SS pp before the
 * first ({@link fcNowBeforeFirstPoint}); null when the pp is not known. It stops where the play
 * is marked failed.
 */
function fcNowAt(sources: WidgetSources, time: number): number | null {
  const { performance } = sources;
  if (performance === null) return null;
  const judged = judgedTime(sources.markedFailTime, time);
  return lastAtOrBefore(performance.points, judged)?.fcPp ?? fcNowBeforeFirstPoint(performance);
}

function progressAt(sources: WidgetSources, time: number): WidgetFrame['progress'] {
  const { firstObjectTime: first, lastObjectEnd: last } = sources;
  const rate = sources.clockRate > 0 ? sources.clockRate : 1;
  const span = playableLength(first, last);
  const elapsed = Math.min(span, Math.max(0, time - first));
  return {
    fraction: time < first ? 0 : span === 0 || time >= last ? 1 : elapsed / span,
    elapsedMs: elapsed / rate,
    totalMs: span / rate,
    intro: time < first,
  };
}

/** The tempo at `time` as heard; before the first timing point, the first one's. */
function bpmAt(sources: WidgetSources, time: number): number | null {
  const first = sources.bpm[0];
  if (first === undefined) return null;
  const entry = lastAtOrBefore(sources.bpm, time) ?? first;
  return entry.value * sources.clockRate;
}

/** The star rating of what was played by `time`; 0 before the first object is judged. */
function starsAt(sources: WidgetSources, time: number): number | null {
  if (sources.performance !== null) {
    return lastAtOrBefore(sources.performance.points, time)?.starRating ?? 0;
  }
  if (sources.difficulty !== null) {
    return lastAtOrBefore(sources.difficulty.timedStars, time)?.value ?? 0;
  }
  return null;
}

/** The width of each strain graph (ms), worked out once rather than every frame. */
const strainWidths = new WeakMap<DifficultyPerformance['strains'], number>();

/** How much time the strain graph covers: the longest skill's sections. */
function strainWidth(strains: DifficultyPerformance['strains']): number {
  let width = strainWidths.get(strains);
  if (width === undefined) {
    let sections = 0;
    for (const peaks of Object.values(strains.skills)) sections = Math.max(sections, peaks.length);
    width = sections * strains.sectionMs;
    strainWidths.set(strains, width);
  }
  return width;
}

function strainPositionAt(difficulty: DifficultyPerformance, time: number): number {
  const { strains } = difficulty;
  const width = strainWidth(strains);
  if (!(width > 0)) return 0;
  return Math.min(1, Math.max(0, (time - strains.startTime) / width));
}

/**
 * The tempo of a beatmap as `WidgetSources.bpm` lists it: one value per uninherited timing
 * point (60,000 / beat length), in time order. Points with a beat length that is not a positive
 * number are left out (they set no tempo).
 */
export function beatmapBpm(timingPoints: readonly TimingPoint[]): TimedValue[] {
  const tempo: TimedValue[] = [];
  for (const point of timingPoints) {
    if (!point.uninherited || !(point.beatLength > 0) || !Number.isFinite(point.beatLength)) {
      continue;
    }
    tempo.push({ time: point.time, value: 60_000 / point.beatLength });
  }
  // A stable sort: points at the same time keep their file order (the later one wins).
  return tempo.sort((a, b) => a.time - b.time);
}

/**
 * The judgement snapshots of a play for `pp.play`: one per fully judged hit object, with the
 * statistics osu!lazer would hold for the same play (`ScoreStatistics`: slider ticks, ends and
 * tails counted as the rules and mods judge them, a stable replay's `CL` included) and, for a
 * stable replay, the ScoreV1 total so far. `events` are every event of one run of the whole play
 * (`recordPlay(...).events`), in order.
 *
 * On a failed stable play the snapshots go on through the fail animation: the objects that
 * come due during it are judged as misses by the engine and counted, as the `.osr` header of
 * such a play counts them.
 *
 * `objects` counts judgement events, not positions in the beatmap: it is how many objects have
 * been judged so far. On a map whose objects overlap in time (a "2B" map) a later object can be
 * judged before an earlier one, so the objects judged need not be the first `objects` of the
 * beatmap's order.
 */
export function scoreSnapshots(
  events: readonly GameEvent[],
  beatmap: ProcessedBeatmap,
  client: RulesClient,
  mods: readonly AppliedMod[],
): ScoreSnapshot[] {
  return judgementSnapshots(events, beatmap, client, mods);
}
