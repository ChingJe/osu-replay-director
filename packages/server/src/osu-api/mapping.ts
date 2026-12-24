/**
 * The osu! API's JSON (v2, `x-api-version: 20240529`) mapped to the application's own types.
 * Everything from the website is checked: a field of the wrong type fails the whole answer
 * with API_ERROR rather than reaching the renderer half-formed. Optional fields the website
 * leaves out get their documented defaults (0 counts, null dates).
 */

import {
  MAX_BADGE_LIST,
  isReplayGrade,
  isSettingValue,
  normalizeMods,
  websitePictureKind,
} from '@ord/core';
import type { WebsitePictureKind } from '@ord/core';
import type {
  AppliedMod,
  ModSettingValue,
  OsuBadge,
  OsuBeatmap,
  OsuRankStatus,
  OsuScore,
  OsuScoreBeatmap,
  OsuUser,
  ScoreStatistics,
} from '@ord/core';
import { OrdError } from '../errors.ts';
import { isFiniteNumber, isRecord } from '../fs/json-guards.ts';

type Json = Record<string, unknown>;

/** The error of an answer that is not shaped as documented. */
export function unexpectedAnswer(detail: string): OrdError {
  return new OrdError(
    'API_ERROR',
    'The osu! website gave an unexpected answer.',
    new Error(detail),
  );
}

function record(value: unknown, what: string): Json {
  if (!isRecord(value)) throw unexpectedAnswer(`${what} is not an object`);
  return value;
}

function integer(value: unknown, what: string): number {
  if (!Number.isSafeInteger(value)) throw unexpectedAnswer(`${what} is not an integer`);
  return value as number;
}

function id(value: unknown, what: string): number {
  const result = integer(value, what);
  if (result < 1) throw unexpectedAnswer(`${what} is not an id`);
  return result;
}

// What is mapped is stored, and read back through the job's and the project's check: nothing
// may pass here that the check refuses.
const MAX_COUNT = 1e12;
/** Times: ms since 1970. */
const MAX_TIME = 1e14;
const MAX_SCORE_PP = 1e6;
const MAX_PLAYER_PP = 1e7;
const MAX_LEVEL = 1000;
const MAX_MONTHS = 1200;
const MAX_MODS = 32;
const MAX_MOD_SETTINGS = 16;
const MOD_ACRONYM = /^[A-Z0-9]{1,4}$/;

/** The longest text of a mod's setting, its name or its value. */
const MAX_MOD_SETTING_TEXT = 64;

function count(value: unknown, what: string): number {
  if (value === undefined || value === null) return 0;
  const result = integer(value, what);
  if (result < 0 || result > MAX_COUNT) throw unexpectedAnswer(`${what} is out of range`);
  return result;
}

/** `value` when it is a number of 0 to `max`; else null. */
function within(value: unknown, max: number): number | null {
  return isFiniteNumber(value) && value >= 0 && value <= max ? value : null;
}

function clamp(value: number, max: number): number {
  return Math.min(max, Math.max(0, value));
}

function text(value: unknown, what: string): string {
  if (typeof value !== 'string') throw unexpectedAnswer(`${what} is not a string`);
  return value;
}

function finite(value: unknown, what: string): number {
  if (!isFiniteNumber(value)) throw unexpectedAnswer(`${what} is not a number`);
  return value;
}

/** A positive id, or null for a missing, null or 0 one (the website writes 0 for "none"). */
function optionalId(value: unknown, what: string): number | null {
  if (value === undefined || value === null || value === 0) return null;
  const id = integer(value, what);
  return id > 0 ? id : null;
}

/** An ISO 8601 date as ms since 1970; null when missing, null or before 1970. */
function optionalDate(value: unknown, what: string): number | null {
  if (value === undefined || value === null) return null;
  const time = Date.parse(text(value, what));
  if (Number.isNaN(time)) throw unexpectedAnswer(`${what} is not a date`);
  return within(time, MAX_TIME);
}

const RANK_STATUSES: readonly OsuRankStatus[] = [
  'graveyard',
  'wip',
  'pending',
  'ranked',
  'approved',
  'qualified',
  'loved',
];

/** The country code in upper case, or null. */
function countryCode(value: unknown): string | null {
  return typeof value === 'string' && /^[A-Za-z]{2}$/.test(value) ? value.toUpperCase() : null;
}

/** The website's picture for players who have not chosen one. */
const GUEST_AVATAR = /\/avatar-guest(?:@2x)?\.png(?:[?#]|$)/;

/**
 * The longest text of a profile or a score's beatmap kept (a badge's description, a title): far
 * beyond what the website allows, so that one odd answer cannot make a job's check fail.
 */
const MAX_KEPT_TEXT = 256;

/** The longest name of a player or a country kept (the website's are far shorter). */
const MAX_NAME = 64;

/**
 * `value` without NUL characters, cut to at most `max` UTF-16 units (what the job check counts),
 * without leaving half of a character that takes two (an emoji) at the end.
 */
function cut(raw: string, max: number): string {
  const value = raw.replaceAll('\0', '');
  if (value.length <= max) return value;
  const end = /[\ud800-\udbff]/.test(value[max - 1] ?? '') ? max - 1 : max;
  return value.slice(0, end);
}

/**
 * A picture's address when it is of `kind` on the website's image hosts; null for none or an
 * address elsewhere (never fetched).
 */
function pictureUrlOrNull(value: unknown, kind: WebsitePictureKind): string | null {
  return typeof value === 'string' && websitePictureKind(value) === kind ? value : null;
}

/**
 * A player's `avatar_url`, when it is a picture of theirs on the image host; null for none, the
 * stand-in picture, or an address elsewhere (never fetched).
 */
function avatarUrl(value: unknown): string | null {
  if (typeof value === 'string' && GUEST_AVATAR.test(value)) return null;
  return pictureUrlOrNull(value, 'avatar');
}

/**
 * The picture on top of a profile (`cover.url`: the player's own, or the preset they chose);
 * null when the answer names none.
 */
function coverUrl(value: unknown): string | null {
  return isRecord(value) ? pictureUrlOrNull(value.url, 'cover') : null;
}

/** The first {@link MAX_BADGE_LIST} badges of a profile, those whose picture is a website's. */
function mapBadges(value: unknown): OsuBadge[] {
  if (!Array.isArray(value)) return [];
  const badges: OsuBadge[] = [];
  for (const item of value) {
    if (!isRecord(item)) continue;
    // The 2x picture (172 × 80) when the website has it, else the standard one.
    const imageUrl =
      pictureUrlOrNull(item['image@2x_url'], 'badge') ?? pictureUrlOrNull(item.image_url, 'badge');
    if (imageUrl === null) continue;
    badges.push({
      imageUrl,
      description: typeof item.description === 'string' ? cut(item.description, MAX_KEPT_TEXT) : '',
    });
    if (badges.length === MAX_BADGE_LIST) break;
  }
  return badges;
}

/** The beatmap of a score by what the website sent with it; undefined when it sent none. */
function mapScoreBeatmap(beatmap: unknown, set: unknown): OsuScoreBeatmap | undefined {
  if (!isRecord(beatmap) || !isRecord(set)) return undefined;
  if (typeof set.title !== 'string' || typeof beatmap.version !== 'string') return undefined;
  const covers = isRecord(set.covers) ? set.covers : {};
  return {
    title: cut(set.title, MAX_KEPT_TEXT),
    version: cut(beatmap.version, MAX_KEPT_TEXT),
    coverUrl: pictureUrlOrNull(covers.card, 'beatmapCover'),
  };
}

/**
 * A difficulty (`BeatmapExtended`); its set comes from `beatmap.beatmapset` unless given
 * (the score endpoint sends them side by side).
 */
export function mapBeatmap(value: unknown, beatmapset?: unknown): OsuBeatmap {
  const beatmap = record(value, 'beatmap');
  const set = record(beatmapset ?? beatmap.beatmapset, 'beatmapset');
  const checksum = beatmap.checksum;
  const status = beatmap.status ?? set.status;
  return {
    beatmapId: id(beatmap.id, 'beatmap.id'),
    beatmapsetId: id(beatmap.beatmapset_id ?? set.id, 'beatmap.beatmapset_id'),
    md5:
      typeof checksum === 'string' && /^[0-9a-fA-F]{32}$/.test(checksum)
        ? checksum.toLowerCase()
        : null,
    version: cut(text(beatmap.version, 'beatmap.version'), MAX_KEPT_TEXT),
    title: cut(text(set.title, 'beatmapset.title'), MAX_KEPT_TEXT),
    artist: cut(text(set.artist, 'beatmapset.artist'), MAX_KEPT_TEXT),
    creator: cut(text(set.creator, 'beatmapset.creator'), MAX_KEPT_TEXT),
    status: RANK_STATUSES.includes(status as OsuRankStatus) ? (status as OsuRankStatus) : 'pending',
    maxCombo:
      beatmap.max_combo === undefined || beatmap.max_combo === null
        ? null
        : count(beatmap.max_combo, 'beatmap.max_combo'),
    playCount: count(beatmap.playcount, 'beatmap.playcount'),
    passCount: count(beatmap.passcount, 'beatmap.passcount'),
    favouriteCount: count(set.favourite_count, 'beatmapset.favourite_count'),
    rankedDate: optionalDate(set.ranked_date, 'beatmapset.ranked_date'),
  };
}

function mapSettings(value: Json, what: string): Record<string, ModSettingValue> {
  const entries = Object.entries(value);
  if (entries.length > MAX_MOD_SETTINGS) throw unexpectedAnswer(`${what} are too many`);
  const settings: Record<string, ModSettingValue> = {};
  for (const [key, setting] of entries) {
    const long =
      key.length > MAX_MOD_SETTING_TEXT ||
      (typeof setting === 'string' && setting.length > MAX_MOD_SETTING_TEXT);
    if (!isSettingValue(setting) || long) throw unexpectedAnswer(`${what}.${key}`);
    settings[key] = setting;
  }
  return settings;
}

function mapMods(value: unknown, stable: boolean): AppliedMod[] {
  if (!Array.isArray(value)) throw unexpectedAnswer('score.mods is not a list');
  if (value.length > MAX_MODS) throw unexpectedAnswer('score.mods are too many');
  const mods: AppliedMod[] = value.map((item, index) => {
    const mod = record(item, `score.mods[${index}]`);
    const acronym = text(mod.acronym, `score.mods[${index}].acronym`).toUpperCase();
    if (!MOD_ACRONYM.test(acronym)) throw unexpectedAnswer(`score.mods[${index}].acronym`);
    if (!isRecord(mod.settings) || Object.keys(mod.settings).length === 0) return { acronym };
    return { acronym, settings: mapSettings(mod.settings, `score.mods[${index}].settings`) };
  });
  // A replay of a stable score carries Classic, as osu!lazer's import of one does.
  if (stable && !mods.some((mod) => mod.acronym === 'CL')) mods.push({ acronym: 'CL' });
  // The website lists the mods in the order they were picked; the application writes them in
  // stable's order (Hidden before Hard Rock), as it does for a replay's own mods.
  return normalizeMods(mods);
}

function mapStatistics(value: unknown): ScoreStatistics {
  const statistics = value === undefined || value === null ? {} : record(value, 'statistics');
  const field = (name: string) => count(statistics[name], `statistics.${name}`);
  return {
    great: field('great'),
    ok: field('ok'),
    meh: field('meh'),
    miss: field('miss'),
    largeTickHit: field('large_tick_hit'),
    largeTickMiss: field('large_tick_miss'),
    smallTickHit: field('small_tick_hit'),
    smallTickMiss: field('small_tick_miss'),
    sliderTailHit: field('slider_tail_hit'),
  };
}

/** Whether a score is of osu!standard (the only ruleset the application plays). */
export function isStandardScore(value: unknown): boolean {
  return isRecord(value) && (value.ruleset_id ?? 0) === 0;
}

/** A score (`Score`, the "solo score" format of API version 20220705 and later). */
export function mapScore(value: unknown): OsuScore {
  const score = record(value, 'score');
  const user = isRecord(score.user) ? score.user : {};
  const legacyScoreId = optionalId(score.legacy_score_id, 'score.legacy_score_id');
  const stable = legacyScoreId !== null;
  const accuracy = finite(score.accuracy, 'score.accuracy');
  const rank = score.rank;
  const beatmapId = isRecord(score.beatmap) ? score.beatmap.id : score.beatmap_id;
  const pp =
    score.pp === undefined || score.pp === null ? null : finite(score.pp, 'score.pp');
  const scoreBeatmap = mapScoreBeatmap(score.beatmap, score.beatmapset);
  return {
    scoreId: id(score.id, 'score.id'),
    legacyScoreId,
    user: {
      userId: id(score.user_id ?? user.id, 'score.user_id'),
      username: cut(text(user.username ?? '', 'score.user.username'), MAX_NAME),
      countryCode: countryCode(user.country_code),
      avatarUrl: avatarUrl(user.avatar_url),
    },
    beatmapId: id(beatmapId, 'score.beatmap_id'),
    ...(scoreBeatmap === undefined ? {} : { beatmap: scoreBeatmap }),
    mods: mapMods(score.mods ?? [], stable),
    statistics: mapStatistics(score.statistics),
    maxCombo: count(score.max_combo, 'score.max_combo'),
    accuracy: clamp(accuracy, 1),
    rank: isReplayGrade(rank) ? rank : 'F',
    pp: within(pp, MAX_SCORE_PP),
    totalScore: count(score.total_score, 'score.total_score'),
    legacyTotalScore: stable ? count(score.legacy_total_score, 'score.legacy_total_score') : null,
    endedAt: optionalDate(score.ended_at, 'score.ended_at') ?? 0,
    passed: score.passed === true,
    hasReplay: (score.has_replay ?? score.replay) === true,
  };
}

/** A profile (`UserExtended` with its osu! `statistics`). */
export function mapUser(value: unknown, fetchedAt: number): OsuUser {
  const json = record(value, 'user');
  const statistics = isRecord(json.statistics) ? json.statistics : {};
  const level = isRecord(statistics.level) ? statistics.level : {};
  const monthly = Array.isArray(json.monthly_playcounts) ? json.monthly_playcounts : [];
  const rank = (name: string): number | null => optionalId(statistics[name], `statistics.${name}`);
  return {
    userId: id(json.id, 'user.id'),
    username: cut(text(json.username, 'user.username'), MAX_NAME),
    countryCode: countryCode(json.country_code),
    avatarUrl: avatarUrl(json.avatar_url),
    globalRank: rank('global_rank'),
    countryRank: rank('country_rank'),
    pp: within(statistics.pp, MAX_PLAYER_PP),
    accuracy: isFiniteNumber(statistics.hit_accuracy)
      ? clamp(statistics.hit_accuracy / 100, 1)
      : null,
    playCount: count(statistics.play_count, 'statistics.play_count'),
    playTimeSeconds: count(statistics.play_time, 'statistics.play_time'),
    level: clamp(
      count(level.current, 'statistics.level.current') +
        (isFiniteNumber(level.progress) ? level.progress / 100 : 0),
      MAX_LEVEL,
    ),
    badges: Array.isArray(json.badges) ? json.badges.length : 0,
    badgeList: mapBadges(json.badges),
    coverUrl: coverUrl(json.cover),
    countryName:
      isRecord(json.country) && typeof json.country.name === 'string'
        ? cut(json.country.name, MAX_NAME) || null
        : null,
    monthlyPlayCounts: monthly
      .map((item, index) => {
        const entry = record(item, `monthly_playcounts[${index}]`);
        const month = text(entry.start_date, `monthly_playcounts[${index}].start_date`);
        if (!/^\d{4}-\d{2}/.test(month)) throw unexpectedAnswer('monthly_playcounts start_date');
        return { month: month.slice(0, 7), count: count(entry.count, 'monthly_playcounts.count') };
      })
      .sort((a, b) => (a.month < b.month ? -1 : a.month > b.month ? 1 : 0))
      .slice(-MAX_MONTHS),
    fetchedAt,
  };
}
