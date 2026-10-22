/**
 * What the application's information widgets (pp, stars, BPM, strain graph, leaderboard, player
 * info, health, progress) show, as data. Everything a widget draws on a frame comes from
 * {@link widgetFrameAt}: a pure function of what is known about the play before it is drawn
 * (`WidgetSources`), the engine's values at that instant (`LiveValues`) and the beatmap time.
 * The player and the export call it the same way, so a widget looks the same in the preview and
 * in the video, and moving to any time shows exactly what playing up to it would.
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
import type { AppliedMod } from '../mods.ts';
import type { RulesClient } from '../types.ts';

/**
 * The information widgets, by the id the layout and `ExportLook.elements` use (they join the
 * renderer's `HUD_ELEMENT_IDS` when they are drawn).
 */
export const INFO_WIDGET_IDS = [
  'pp',
  'stars',
  'bpm',
  'strainGraph',
  'leaderboard',
  'playerInfo',
  'health',
  'progress',
] as const;
export type InfoWidgetId = (typeof INFO_WIDGET_IDS)[number];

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
   * `pp` (default): the player's live pp against the scores' pp, comparable between stable and
   * lazer scores. `score`: live total score against `legacyTotalScore` for a stable play, else
   * `totalScore` (a lazer play's standardised score).
   */
  order: LeaderboardOrder;
}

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
  /** The difficulty's online leaderboard; null without the osu! API or when not ranked. */
  leaderboard: LeaderboardSource | null;
  /**
   * The player's profile (the online part of the player info); null without the API, for Auto,
   * or when not found.
   */
  player: OsuUser | null;
  /** The player's name as the replay names it ("Auto" for Auto). */
  playerName: string;
  /** When the play failed; null when it did not. */
  failTime: number | null;
}

/** The engine's values at the frame's time (the session's HUD state). */
export interface LiveValues {
  score: number;
  /** 0–1. */
  accuracy: number;
  combo: number;
  maxCombo: number;
  /** 0–1. */
  health: number;
}

/** One row of the live leaderboard. */
export interface LeaderboardRow {
  /** 1-based, after the player's live row is placed. */
  rank: number;
  username: string;
  /** null for the live row of Auto. */
  userId: number | null;
  pp: number | null;
  /** In the leaderboard's `order` units. */
  score: number;
  /** 0–1. */
  accuracy: number;
  maxCombo: number;
  misses: number;
  mods: string[];
  /** The live row of the play being shown. */
  live: boolean;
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
  };
  /** 0–1, the engine's. */
  health: number;
  /**
   * Where `time` is on the strain graph, 0–1 of its width (null without `difficulty`); the graph
   * itself is `difficulty.strains`.
   */
  strainPosition: number | null;
  /** null without a leaderboard. */
  leaderboard: { rows: LeaderboardRow[]; liveRank: number } | null;
  failed: boolean;
}

/**
 * Everything the information widgets show at beatmap time `time`. Pure; cheap enough to call
 * every frame (binary searches over the sources).
 */
export function widgetFrameAt(sources: WidgetSources, live: LiveValues, time: number): WidgetFrame {
  void sources;
  void live;
  void time;
  throw new Error('not implemented');
}

/**
 * The tempo of a beatmap as `WidgetSources.bpm` lists it: one value per uninherited timing
 * point (60,000 / beat length), in time order.
 */
export function beatmapBpm(timingPoints: readonly TimingPoint[]): TimedValue[] {
  void timingPoints;
  throw new Error('not implemented');
}

/**
 * The judgement snapshots of a play for `pp.play`: one per fully judged hit object, with the
 * statistics osu!lazer would hold for the same play (`ScoreStatistics`: slider ticks, ends and
 * tails counted as the rules and mods judge them, a stable replay's `CL` included) and, for a
 * stable replay, the ScoreV1 total so far. `events` are every event of one run of the whole play
 * (`recordPlay(...).events`), in order.
 */
export function scoreSnapshots(
  events: readonly GameEvent[],
  beatmap: ProcessedBeatmap,
  client: RulesClient,
  mods: readonly AppliedMod[],
): ScoreSnapshot[] {
  void events;
  void beatmap;
  void client;
  void mods;
  throw new Error('not implemented');
}
