/**
 * The scenes of a video (player card, beatmap card, results) as data: `SceneData` holds the
 * fields of the play that a scene's style pack can read (see {@link SCENE_FIELDS}); the pack
 * draws the card on a 1920x1080 canvas at any instant of the scene (`sceneTime`). The built-in
 * card styles are packs like any other (the results card also covers a failed play).
 *
 * Without the osu! API, for Auto and for a player the website does not have, the online fields
 * are null and the elements that need them are not drawn (nothing shows an empty box); a hint to
 * connect the API is shown by the application, never in the video.
 */

import type { ReplayGrade } from '../api-library.ts';
import type { OsuBeatmap, OsuRankStatus, OsuScore, OsuUser } from '../api-osu.ts';
import type { StrainPeaks } from '../api-performance.ts';
import { clampUnit } from '../math.ts';
import type { BeatmapOverrides } from '../styles/beatmap-overrides.ts';
import type { PlayerOverrides } from '../styles/player-overrides.ts';
import { beatmapValues } from './beatmap-values.ts';
import { playerValues, shownPlace } from './player-values.ts';
import { shownTopPlays } from './top-plays-shown.ts';
import type { TopPlays } from './top-plays.ts';
import { modAcronyms } from '../mods.ts';
import type { AppliedMod } from '../mods.ts';
import { formatAccuracy, gradeLetter } from '../grades.ts';
import { formatStars } from '../star-colors.ts';
import type { HitCounts } from '../rules/results.ts';
import { formatClockTime, formatWholeNumber, zonedDateToken } from '../text.ts';
import type { RulesClient } from '../types.ts';

// ---------------------------------------------------------------------------
// Data
// ---------------------------------------------------------------------------

/**
 * Everything a scene can show about one play. Built once per play by the page (`sceneData` in
 * the renderer) from the replay, the beatmap, the engine's run, the pp and, with the API, the
 * website. Numbers are raw; templates format them (see {@link sceneText}).
 */
export interface SceneData {
  player: {
    /** As the replay names it; "Auto" for Auto. */
    name: string;
    /** When the play was set; null for Auto. */
    playedAt: number | null;
    /**
     * The zone the date is written in, minutes ahead of UTC (an export job's, so that every text
     * of the video writes the same date wherever it is made); null or absent: local time.
     */
    utcOffset?: number | null;
    online: OsuUser | null;
    /**
     * What the card shows of the player in place of the above (its clip's own values); absent:
     * the replay's and the website's. Read through `playerValues`.
     */
    overrides?: PlayerOverrides;
  };
  beatmap: {
    title: string;
    artist: string;
    version: string;
    creator: string;
    /**
     * The beatmap's own difficulty, as the file says it and before the play's mods (rate 1, no
     * EZ, HR or DA): what a card shows beside the values under the mods (`cs`, `ar`…).
     */
    base: {
      cs: number;
      ar: number;
      od: number;
      hp: number;
      bpm: { main: number; min: number; max: number };
      /** From the first object to the end of the last, ms. */
      lengthMs: number;
    };
    /** Under the play's mods (EZ, HR, DA…). */
    cs: number;
    ar: number;
    od: number;
    hp: number;
    /** What the values mean at the play's rate: approach time, 300 window (±), circle radius (osu! px). */
    arMs: number;
    odMs: number;
    csPx: number;
    /** BPM as heard (× clock rate): the main one, and the lowest and highest. */
    bpm: { main: number; min: number; max: number };
    /** Real time from the first object to the end of the last, ms (÷ clock rate). */
    lengthMs: number;
    /** Under the play's mods; null until computed. */
    stars: number | null;
    maxCombo: number | null;
    strains: StrainPeaks | null;
    /** The library's `ord://` URL of the background; null when it has none. */
    backgroundUrl: string | null;
    online: OsuBeatmap | null;
    /** What the card shows of the website's values in place of `online`'s; read through `beatmapValues`. */
    overrides?: BeatmapOverrides;
  };
  play: {
    client: RulesClient;
    mods: AppliedMod[];
    /** Whether the play is Auto's (the replay is Auto, not a replay file), not a player's. */
    auto: boolean;
    /** At the end of the play (or the fail). */
    score: number;
    accuracy: number;
    maxCombo: number;
    counts: HitCounts;
    /** Null at a moment of a play whose information is not loaded yet, as the HUD has it. */
    grade: ReplayGrade | null;
    /** null until computed (or for a failed play, which the website gives none; see `failed`). */
    pp: number | null;
    fcPp: number | null;
    ssPp: number | null;
    /**
     * How many slider breaks the play has: combo breaks with no missed object at that moment,
     * by the client's own rules, up to the fail (the time line marks the same ones). 0 for Auto.
     */
    sliderBreaks: number;
    /** By the end of the play (or the fail); null before the first hit; absent: not known. */
    unstableRate?: number | null;
    /** The calculator's version, for the "pp source" note. */
    calculator: string | null;
    /**
     * For a play marked failed (its grade is F; it stopped there, or went on as lazer's
     * multiplayer plays do): when health ran out (real ms into the play) and how much of the
     * beatmap that was (0–1).
     */
    failed: { atMs: number; fraction: number } | null;
  };
  /**
   * What the website told of the player and this play among the player's scores; null when it
   * gave no player (no API, Auto, a player it does not have). The beatmap's own website data is
   * `beatmap.online`.
   */
  online: {
    /**
     * Where the play's row is on the leaderboard element at the end of the play (its order and
     * its mods filter); null when the place is not known (a failed play, Auto, below a board
     * that came back full).
     */
    leaderboardRank: number | null;
    /**
     * The mods the leaderboard element is filtered by (`HDDT, HD`): the place is then one among
     * the scores of those mods only, not on the whole beatmap; null for the global board.
     */
    leaderboardFilter: string | null;
    /**
     * Always null: the leaderboard is read now, not when the play was set, so who held the first
     * place then cannot be told. Kept so that style packs that read it still load.
     */
    previousFirst: OsuScore | null;
    /** The player's best scores, best first, and the index this play takes among them (null: none). */
    topPlays: OsuScore[];
    topPlayIndex: number | null;
    /**
     * Whether this play is a new best score: not one the player had already set. A play the
     * website already lists (replayed from the player's own history) is new only when it is the
     * newest of their best scores. Meaningful with `topPlayIndex`; false without one.
     */
    topPlayIsNew: boolean;
    /**
     * The player's total pp before and with this play (the website's weighting: the n-th best
     * score counts 0.95^n). The ranks after are not estimated.
     */
    totalPpBefore: number | null;
    totalPpAfter: number | null;
    /**
     * Set when this play counts among the best scores (the beatmap gives pp, it is no failure
     * and it beats the score of the same beatmap it replaces): its pp, and the pp of the score
     * it replaces (null: it replaces none; its own pp when the website already lists it). A card
     * that lists other best scores places the play again with these. Absent: not known, and the
     * play counts when `topPlayIndex` names a place.
     */
    countsAs?: { pp: number; supersededPp: number | null };
    /**
     * The player's earlier score of the beatmap that this play replaces, and its index among the
     * best scores before the play; it is not in `topPlays`. A card lists it until the play is over.
     */
    replaced?: { score: OsuScore; at: number };
    /**
     * The index in `topPlays` of this very play, where the website's list has it and the play is
     * not placed among them (`topPlayIndex` is null). A card leaves it out until the play is over.
     */
    ownRow?: number;
  } | null;
  /**
   * `play` is a moment of the play, not its result (see `sceneDataAt`); absent: the result.
   */
  unfinished?: true;
  /**
   * The best scores the card changed (its clip's own); absent: the card lists the website's.
   * Read through `shownTopPlays`.
   */
  topPlays?: TopPlays;
  /**
   * The website's pictures the scene shows, by their address (`isWebsitePictureUrl`), with the
   * SHA-256 of the downloaded picture (`osuApi.pictures`): the player's cover and badges and the
   * covers of the best scores in view. An address not listed has no picture (not downloaded, or
   * not available), and what shows it is left out.
   */
  pictures: Readonly<Record<string, string>>;
}

/**
 * The fields a pack's element can show, by path into {@link SceneData}. Fields that are null
 * (missing data) make their element hidden.
 */
export const SCENE_FIELDS = [
  'player.name',
  'player.playedAt',
  'player.country',
  'player.countryName',
  'player.globalRank',
  'player.countryRank',
  'player.pp',
  'player.accuracy',
  'player.playCount',
  'player.playTime',
  'player.level',
  'player.badges',
  'beatmap.title',
  'beatmap.artist',
  'beatmap.version',
  'beatmap.creator',
  'beatmap.stars',
  'beatmap.bpm',
  'beatmap.length',
  'beatmap.maxCombo',
  'beatmap.cs',
  'beatmap.ar',
  'beatmap.od',
  'beatmap.hp',
  'beatmap.arMs',
  'beatmap.odMs',
  'beatmap.csPx',
  'beatmap.base.cs',
  'beatmap.base.ar',
  'beatmap.base.od',
  'beatmap.base.hp',
  'beatmap.base.bpm',
  'beatmap.base.length',
  'beatmap.favourites',
  'beatmap.playCount',
  'beatmap.passRate',
  'beatmap.rankedDate',
  'beatmap.status',
  'play.score',
  'play.accuracy',
  'play.maxCombo',
  'play.grade',
  'play.mods',
  'play.pp',
  'play.fcPp',
  'play.ssPp',
  'play.count300',
  'play.count100',
  'play.count50',
  'play.countMiss',
  'play.unstableRate',
  'play.failedAt',
  'play.failedFraction',
  'play.calculator',
  'online.leaderboardRank',
  'online.leaderboardFilter',
  'online.totalPp',
] as const;
export type SceneField = (typeof SCENE_FIELDS)[number];

function failedTexts(failed: NonNullable<SceneData['play']['failed']>): {
  at: string;
  share: string;
} {
  return {
    at: formatDuration(failed.atMs),
    share: `${Math.floor(clampUnit(failed.fraction) * 100)}%`,
  };
}

/**
 * A field as text, the way every template writes it: thousands separators (`1,284`), accuracy
 * with two decimals and `%`, pp rounded with `pp`, stars with two decimals, lengths as `m:ss`,
 * ranks as `#1,251`, dates as `YYYY-MM-DD`, combos with `x`, mods as acronyms (`HD DT`, `NM`
 * when none), BPM as `180` or `180–270`, `online.totalPp` as `9,872 → 9,901pp`. Null when the
 * field's data is missing.
 */
export function sceneText(data: SceneData, field: SceneField): string | null {
  const { player, beatmap, play } = data;
  const user = player.online;
  const shown = playerValues(player.overrides, { name: player.name, online: user });
  const website = beatmap.online;
  const known = beatmapValues(beatmap.overrides, website);
  switch (field) {
    case 'player.name':
      return shown.name;
    case 'player.playedAt':
      return player.playedAt === null
        ? null
        : zonedDateToken(player.playedAt, player.utcOffset ?? null);
    case 'player.country':
      return shown.country;
    case 'player.countryName':
      return shown.countryName;
    case 'player.globalRank':
      return formatRank(shown.globalRank);
    case 'player.countryRank':
      return formatRank(shown.countryRank);
    case 'player.pp':
      return shown.pp === null ? null : formatPp(shown.pp);
    case 'player.accuracy':
      return shown.accuracy === null ? null : `${formatAccuracy(shown.accuracy, play.client)}%`;
    case 'player.playCount':
      return shown.playCount === null ? null : formatWholeNumber(shown.playCount);
    case 'player.playTime':
      return shown.playTimeSeconds === null
        ? null
        : `${formatWholeNumber(Math.floor(shown.playTimeSeconds / 3600))} h`;
    case 'player.level':
      return shown.level === null ? null : formatWholeNumber(Math.floor(shown.level));
    case 'player.badges':
      return shown.badges === null ? null : formatWholeNumber(shown.badges.total);
    case 'beatmap.title':
      return beatmap.title;
    case 'beatmap.artist':
      return beatmap.artist;
    case 'beatmap.version':
      return beatmap.version;
    case 'beatmap.creator':
      return beatmap.creator;
    case 'beatmap.stars':
      return beatmap.stars === null ? null : formatStars(beatmap.stars);
    case 'beatmap.bpm':
      return formatBpm(beatmap.bpm);
    case 'beatmap.length':
      return formatDuration(beatmap.lengthMs);
    case 'beatmap.maxCombo':
      return beatmap.maxCombo === null ? null : formatCombo(beatmap.maxCombo);
    case 'beatmap.cs':
      return formatDifficulty(beatmap.cs);
    case 'beatmap.ar':
      return formatDifficulty(beatmap.ar);
    case 'beatmap.od':
      return formatDifficulty(beatmap.od);
    case 'beatmap.hp':
      return formatDifficulty(beatmap.hp);
    case 'beatmap.arMs':
      return `${formatWholeNumber(beatmap.arMs)} ms`;
    case 'beatmap.odMs':
      return `±${formatWholeNumber(beatmap.odMs)} ms`;
    case 'beatmap.csPx':
      return `${formatWholeNumber(beatmap.csPx)} px`;
    case 'beatmap.base.cs':
      return formatDifficulty(beatmap.base.cs);
    case 'beatmap.base.ar':
      return formatDifficulty(beatmap.base.ar);
    case 'beatmap.base.od':
      return formatDifficulty(beatmap.base.od);
    case 'beatmap.base.hp':
      return formatDifficulty(beatmap.base.hp);
    case 'beatmap.base.bpm':
      return formatBpm(beatmap.base.bpm);
    case 'beatmap.base.length':
      return formatDuration(beatmap.base.lengthMs);
    case 'beatmap.favourites':
      return known.favourites === null ? null : formatWholeNumber(known.favourites);
    case 'beatmap.playCount':
      return known.playCount === null ? null : formatWholeNumber(known.playCount);
    case 'beatmap.passRate':
      return website && website.playCount > 0
        ? formatPercent(website.passCount / website.playCount)
        : null;
    case 'beatmap.rankedDate':
      return known.rankedDate;
    case 'beatmap.status':
      return known.status === null ? null : BEATMAP_STATUS_NAMES[known.status];
    case 'play.score':
      return formatWholeNumber(play.score);
    case 'play.accuracy':
      return `${formatAccuracy(play.accuracy, play.client)}%`;
    case 'play.maxCombo':
      return formatCombo(play.maxCombo);
    case 'play.grade':
      return play.grade === null ? null : gradeLetter(play.grade);
    case 'play.mods':
      return modAcronyms(play.mods).join(' ');
    case 'play.pp':
      return play.pp === null ? null : formatPp(play.pp);
    case 'play.fcPp':
      return play.fcPp === null ? null : formatPp(play.fcPp);
    case 'play.ssPp':
      return play.ssPp === null ? null : formatPp(play.ssPp);
    case 'play.count300':
      return formatWholeNumber(play.counts.count300);
    case 'play.count100':
      return formatWholeNumber(play.counts.count100);
    case 'play.count50':
      return formatWholeNumber(play.counts.count50);
    case 'play.countMiss':
      return formatWholeNumber(play.counts.countMiss);
    case 'play.unstableRate':
      return play.unstableRate == null ? null : play.unstableRate.toFixed(1);
    case 'play.failedAt':
      return play.failed ? failedTexts(play.failed).at : null;
    case 'play.failedFraction':
      return play.failed ? failedTexts(play.failed).share : null;
    case 'play.calculator':
      return play.calculator;
    case 'online.leaderboardRank':
      return formatRank(shownPlace(data).rank);
    case 'online.leaderboardFilter':
      return shownPlace(data).filter;
    case 'online.totalPp': {
      const total = shownTopPlays(data);
      return total.totalBefore === null || total.totalAfter === null
        ? null
        : `${formatWholeNumber(total.totalBefore)} → ${formatPp(total.totalAfter)}`;
    }
  }
}

export const BEATMAP_STATUS_NAMES: Readonly<Record<OsuRankStatus, string>> = {
  graveyard: 'Graveyard',
  wip: 'WIP',
  pending: 'Pending',
  ranked: 'Ranked',
  approved: 'Approved',
  qualified: 'Qualified',
  loved: 'Loved',
};

function formatPp(pp: number): string {
  return `${formatWholeNumber(pp)}pp`;
}

function formatCombo(combo: number): string {
  return `${formatWholeNumber(combo)}x`;
}

function formatRank(rank: number | null): string | null {
  return rank === null ? null : `#${formatWholeNumber(rank)}`;
}

/** A 0–1 ratio as a percentage with two decimals, rounded. */
function formatPercent(ratio: number): string {
  return `${(clampUnit(ratio) * 100).toFixed(2)}%`;
}

/** `m:ss` of a duration in ms (whole seconds, rounded down). */
function formatDuration(ms: number): string {
  return formatClockTime(ms / 1000, 'floor');
}

/** A difficulty value with up to two decimals and at least one: `4.0`, `9.5`, `10.33`. */
function formatDifficulty(value: number): string {
  const text = (Math.round(value * 100) / 100).toFixed(2);
  return text.endsWith('0') ? text.slice(0, -1) : text;
}

function formatBpm(bpm: SceneData['beatmap']['bpm']): string {
  const min = Math.round(bpm.min);
  const max = Math.round(bpm.max);
  return min === max ? String(Math.round(bpm.main)) : `${min}–${max}`;
}
