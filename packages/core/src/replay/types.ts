/**
 * What an `.osr` replay holds: the score header, the life bar, the recorded
 * frames and, for osu!lazer replays, lazer's extra score information.
 *
 * Everything is plain serialisable data. Times are beatmap time in
 * milliseconds and positions are osu! pixels on the 512x384 playfield.
 */

import type { AppliedMod } from '../mods.ts';
import type { RulesClient } from '../types.ts';

/** The judgement counts of the header, as stable's score screen shows them. */
export interface ReplayCounts {
  readonly n300: number;
  readonly n100: number;
  readonly n50: number;
  /** Geki (all 300s in a combo); always 0 in lazer replays. */
  readonly geki: number;
  /** Katu (no 50 or miss in a combo); always 0 in lazer replays. */
  readonly katu: number;
  readonly miss: number;
}

/** One point of the life bar graph. */
export interface LifeBarPoint {
  readonly time: number;
  /** Health, 0 to 1. */
  readonly health: number;
}

/**
 * One recorded frame, after the corrections every client applies when it
 * loads a replay (see `parseOsr`).
 */
export interface ReplayFrame {
  /**
   * Integer milliseconds; never less than the previous frame's, except in a
   * stable replay, which keeps frames that come back in time.
   */
  readonly time: number;
  readonly x: number;
  readonly y: number;
  /** The button bits (`ReplayButton`). */
  readonly buttons: number;
}

/** Bits of `ReplayFrame.buttons`. */
export const ReplayButton = {
  /** Left mouse button, or K1 (which sets it as well). */
  M1: 1,
  /** Right mouse button, or K2 (which sets it as well). */
  M2: 2,
  K1: 4,
  K2: 8,
  Smoke: 16,
} as const;

/**
 * Names of the hit results in lazer's score statistics (the `EnumMember`
 * names of osu!lazer's `HitResult`).
 */
export const LAZER_HIT_RESULTS = [
  'miss',
  'meh',
  'ok',
  'good',
  'great',
  'perfect',
  'small_tick_miss',
  'small_tick_hit',
  'large_tick_miss',
  'large_tick_hit',
  'small_bonus',
  'large_bonus',
  'ignore_miss',
  'ignore_hit',
  'combo_break',
  'slider_tail_hit',
  'legacy_combo_increase',
] as const;
export type LazerHitResult = (typeof LAZER_HIT_RESULTS)[number];

/** Number of judgements per result; a missing key is 0. */
export type LazerStatistics = Readonly<Partial<Record<LazerHitResult, number>>>;

/** The extra score information lazer stores in its replays. */
export interface LazerScoreInfo {
  /** The score's online id, or null when it has none. */
  readonly onlineId: number | null;
  /**
   * The mods with their settings; settings at their default values are not
   * written. Acronyms in upper case.
   */
  readonly mods: readonly AppliedMod[];
  readonly statistics: LazerStatistics;
  /** The statistics of a play that hits everything. */
  readonly maximumStatistics: LazerStatistics;
  /** May be empty. */
  readonly clientVersion: string;
  /** `XH`, `X`, `SH`, `S`, `A`, `B`, `C`, `D` or `F`; null when absent. */
  readonly rank: string | null;
  /** Null when absent. */
  readonly userId: number | null;
  /** Null when absent. */
  readonly totalScoreWithoutMods: number | null;
  /** Times at which the player paused. */
  readonly pauses: readonly number[];
}

/** Everything of a parsed `.osr` file except its frames. */
export interface ReplayHeader {
  /** Game mode: 0 is osu!standard, the only mode `parseOsr` accepts. */
  readonly mode: number;
  /**
   * The game version: stable's build date (`YYYYMMDD`), or 30000000 and
   * above for lazer.
   */
  readonly version: number;
  /** Which client recorded it, from `version`. */
  readonly client: RulesClient;
  /** MD5 of the beatmap's `.osu` file, lower-case hex. */
  readonly beatmapMd5: string | null;
  readonly playerName: string | null;
  readonly replayMd5: string | null;
  readonly counts: ReplayCounts;
  /** Total score as the client shows it (ScoreV1 for stable). */
  readonly score: number;
  readonly maxCombo: number;
  readonly perfect: boolean;
  /** The mods as stable's bit flags (lazer writes an approximation). */
  readonly modsBits: number;
  /**
   * The mods of the play: lazer's own list with settings, or the mods of
   * `modsBits` plus `CL` (Classic) for a stable replay, as lazer does.
   */
  readonly mods: readonly AppliedMod[];
  /** Empty when the file has none (replays from the osu! API, lazer). */
  readonly lifeBar: readonly LifeBarPoint[];
  /** When the play was set, in milliseconds since 1970-01-01 UTC. */
  readonly timestamp: number;
  /**
   * The score id in the header: stable's online score id. Lazer writes none
   * there (see `LazerScoreInfo.onlineId`). Null when there is none.
   */
  readonly onlineScoreId: number | null;
  /** Target Practice's accuracy, present only with that mod. */
  readonly targetPracticeAccuracy: number | null;
  /** Lazer's extra information; null for stable replays. */
  readonly lazer: LazerScoreInfo | null;
}

/** A parsed `.osr` file: its header and the recorded frames. */
export interface Replay extends ReplayHeader {
  readonly frames: readonly ReplayFrame[];
  /** The seed of the random number generator frame; null when there is none. */
  readonly rngSeed: number | null;
}
