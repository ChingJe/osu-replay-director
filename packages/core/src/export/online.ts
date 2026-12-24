/**
 * What the osu! website told of a play, as an export job keeps it (`ExportJob.online`): the
 * difficulty on the website, its leaderboard, the player's profile and best scores, and the
 * profile pictures the video draws. The preview's own answers are written into the job when it
 * is made, and the export draws from them alone: it asks the website nothing, so a video made
 * later, or offline, draws what the preview did. Every part is null (the pictures empty) where
 * the website told nothing: no API, Auto, a beatmap it does not have or does not rank.
 *
 * The check is as strict as the rest of a job's: exactly the fields of each value, every number
 * in range, lists no longer than the website gives, and a picture only of a player the job
 * names.
 */

import { MAX_PICTURES, SHA256_HEX, checkAvatarRefs } from '../asset-refs.ts';
import type { AvatarRef, PictureRef } from '../asset-refs.ts';
import type { ReplayGrade } from '../api-library.ts';
import { isWebsitePictureUrl, websitePictureKind } from '../osu-api/picture-url.ts';
import { MAX_BADGE_LIST } from '../api-osu.ts';
import type { OsuBeatmap, OsuRankStatus, OsuScore, OsuUser } from '../api-osu.ts';
import type { ScoreStatistics } from '../api-performance.ts';
import {
  boolean,
  fail,
  integer,
  isPlainObject,
  list,
  number,
  object,
  oneOf,
  pattern,
  text,
} from '../field-checks.ts';
import { REPLAY_GRADES } from '../grades.ts';
import { effectiveModsFilter, MODS_MODES } from '../widgets/leaderboard-filter.ts';
import type { LeaderboardOrder } from '../widgets/widget-data.ts';
import { checkMods } from './check-job-parts.ts';

/**
 * One leaderboard of the website as a job keeps it: the scores the requests of one mods filter
 * gave, merged (see `mergeLeaderboards`), best first, before the clips that show it rank and cut
 * them. Each clip of the job that shows the play's place has the board of its own filter.
 */
export interface ExportBoard {
  /**
   * The mods filter, as the JSON of what decides the scores it lists (`effectiveModsFilter`), so
   * that two clips with the same filter share the board.
   */
  filter: string;
  /**
   * What the scores of a filtered board were merged by (the merge keeps the best 100 in that
   * order); null for the global leaderboard, which is one request and the same in either order.
   */
  order: LeaderboardOrder | null;
  /** The merged scores, best first; null when the website had none (no leaderboard, no answer). */
  scores: OsuScore[] | null;
  /**
   * Whether some requests of a filtered leaderboard failed, so that it lists less than it
   * should; the export tells the user.
   */
  incomplete: boolean;
  /**
   * The lowest score of every request behind the leaderboard that came back full: when there is
   * one, more scores exist below the leaderboard, so a play below all of its rows has no known
   * place (`LeaderboardSource.limits`).
   */
  limits: OsuScore[];
}

/** The most boards a job keeps: one for each mods filter and order a clip of the job asks for. */
const MAX_EXPORT_BOARDS = 64;

export interface ExportOnline {
  /** The difficulty on the website (its ids, state and counts); null when not known. */
  beatmap: OsuBeatmap | null;
  /** The leaderboards the clips of the job ask for, each filter and order once. */
  boards: ExportBoard[];
  /** The player's profile; null for Auto, without the API, or when not found. */
  player: OsuUser | null;
  /**
   * The player's best scores, best first (the scenes place the play among them and add up the
   * player's pp); null when not known, or not needed (a program without scenes).
   */
  topPlays: OsuScore[] | null;
  /** The profile pictures the video draws, each of a player named above. */
  avatars: AvatarRef[];
  /**
   * The other pictures of the website the video draws (the player's cover and badges, the covers
   * of the best scores in view), each of an address the data above names.
   */
  pictures: PictureRef[];
}

/** The most scores the website gives of a leaderboard or of a player's best. */
const MAX_SCORES = 100;
const MAX_ID = Number.MAX_SAFE_INTEGER;
/** Far past any count, combo or score the website gives; finite all the same. */
const MAX_COUNT = 1e12;
/** Times: ms since 1970, up to the year 5000. */
const MAX_TIME = 1e14;
const MAX_NAME = 64;
const MAX_TEXT = 512;

const RANK_STATUSES = [
  'graveyard',
  'wip',
  'pending',
  'ranked',
  'approved',
  'qualified',
  'loved',
] as const satisfies readonly OsuRankStatus[];

const STATISTICS = [
  'great',
  'ok',
  'meh',
  'miss',
  'largeTickHit',
  'largeTickMiss',
  'smallTickHit',
  'smallTickMiss',
  'sliderTailHit',
] as const satisfies readonly (keyof ScoreStatistics)[];

function nullable<T>(value: unknown, check: (value: unknown) => T): T | null {
  return value === null ? null : check(value);
}

function id(value: unknown, path: string): number {
  return integer(value, path, 1, MAX_ID);
}

function count(value: unknown, path: string): number {
  return integer(value, path, 0, MAX_COUNT);
}

function time(value: unknown, path: string): number {
  return number(value, path, 0, MAX_TIME);
}

const SUMMARY_FIELDS = ['userId', 'username', 'countryCode', 'avatarUrl'] as const;

/** The fields of a player as a score names them (the caller has checked the object). */
function checkSummary(fields: Record<string, unknown>, path: string): number {
  const userId = id(fields.userId, `${path}.userId`);
  // Empty for a score whose answer names no player.
  text(fields.username, `${path}.username`, MAX_NAME, 0);
  nullable(fields.countryCode, (code) =>
    pattern(code, `${path}.countryCode`, /^[A-Z]{2}$/, 'a country code'),
  );
  nullable(fields.avatarUrl, (url) => {
    if (typeof url !== 'string' || websitePictureKind(url) !== 'avatar') {
      fail(`${path}.avatarUrl`, 'a picture of the website’s image host');
    }
    return url;
  });
  return userId;
}

/** A picture's address of the website's image hosts; the caller says which kind it is. */
function requirePictureUrl(
  value: unknown,
  path: string,
  kind: 'cover' | 'badge' | 'beatmapCover',
): string {
  if (typeof value !== 'string' || websitePictureKind(value) !== kind) {
    fail(path, `a ${kind} picture of the website’s image host`);
  }
  return value;
}

export function checkBeatmap(value: unknown, path: string): void {
  const fields = object(value, path, [
    'beatmapId',
    'beatmapsetId',
    'md5',
    'version',
    'title',
    'artist',
    'creator',
    'status',
    'maxCombo',
    'playCount',
    'passCount',
    'favouriteCount',
    'rankedDate',
  ]);
  id(fields.beatmapId, `${path}.beatmapId`);
  id(fields.beatmapsetId, `${path}.beatmapsetId`);
  nullable(fields.md5, (md5) => pattern(md5, `${path}.md5`, /^[0-9a-f]{32}$/, 'an MD5'));
  for (const key of ['version', 'title', 'artist', 'creator'] as const) {
    text(fields[key], `${path}.${key}`, MAX_TEXT, 0);
  }
  oneOf(fields.status, `${path}.status`, RANK_STATUSES);
  nullable(fields.maxCombo, (combo) => count(combo, `${path}.maxCombo`));
  for (const key of ['playCount', 'passCount', 'favouriteCount'] as const) {
    count(fields[key], `${path}.${key}`);
  }
  nullable(fields.rankedDate, (date) => time(date, `${path}.rankedDate`));
}

/** Checks a score; returns its player's id. */
function checkScore(value: unknown, path: string): number {
  const fields = object(
    value,
    path,
    [
      'scoreId',
      'legacyScoreId',
      'user',
      'beatmapId',
      'mods',
      'statistics',
      'maxCombo',
      'accuracy',
      'rank',
      'pp',
      'totalScore',
      'legacyTotalScore',
      'endedAt',
      'passed',
      'hasReplay',
    ],
    ['beatmap'],
  );
  id(fields.scoreId, `${path}.scoreId`);
  nullable(fields.legacyScoreId, (legacy) => id(legacy, `${path}.legacyScoreId`));
  const userId = checkSummary(object(fields.user, `${path}.user`, SUMMARY_FIELDS), `${path}.user`);
  id(fields.beatmapId, `${path}.beatmapId`);
  if (fields.beatmap !== undefined) {
    const beatmap = object(fields.beatmap, `${path}.beatmap`, ['title', 'version', 'coverUrl']);
    text(beatmap.title, `${path}.beatmap.title`, MAX_TEXT, 0);
    text(beatmap.version, `${path}.beatmap.version`, MAX_TEXT, 0);
    nullable(beatmap.coverUrl, (url) =>
      requirePictureUrl(url, `${path}.beatmap.coverUrl`, 'beatmapCover'),
    );
  }
  checkMods(fields.mods, `${path}.mods`);
  const statistics = object(fields.statistics, `${path}.statistics`, STATISTICS);
  for (const key of STATISTICS) count(statistics[key], `${path}.statistics.${key}`);
  count(fields.maxCombo, `${path}.maxCombo`);
  number(fields.accuracy, `${path}.accuracy`, 0, 1);
  oneOf(fields.rank, `${path}.rank`, REPLAY_GRADES as readonly ReplayGrade[]);
  nullable(fields.pp, (pp) => number(pp, `${path}.pp`, 0, 1e6));
  count(fields.totalScore, `${path}.totalScore`);
  nullable(fields.legacyTotalScore, (score) => count(score, `${path}.legacyTotalScore`));
  time(fields.endedAt, `${path}.endedAt`);
  boolean(fields.passed, `${path}.passed`);
  boolean(fields.hasReplay, `${path}.hasReplay`);
  return userId;
}

/** Throws `Invalid` unless `value` is a player's profile as `osuApi.user` gives it; returns their id. */
export function checkUser(value: unknown, path: string): number {
  const fields = object(value, path, [
    ...SUMMARY_FIELDS,
    'globalRank',
    'countryRank',
    'pp',
    'accuracy',
    'playCount',
    'playTimeSeconds',
    'level',
    'badges',
    'badgeList',
    'coverUrl',
    'countryName',
    'monthlyPlayCounts',
    'fetchedAt',
  ]);
  const userId = checkSummary(fields, path);
  nullable(fields.globalRank, (rank) => id(rank, `${path}.globalRank`));
  nullable(fields.countryRank, (rank) => id(rank, `${path}.countryRank`));
  // Both may be null (a profile the website gave none for); jobs kept before read as numbers.
  nullable(fields.pp, (pp) => number(pp, `${path}.pp`, 0, 1e7));
  nullable(fields.accuracy, (accuracy) => number(accuracy, `${path}.accuracy`, 0, 1));
  count(fields.playCount, `${path}.playCount`);
  count(fields.playTimeSeconds, `${path}.playTimeSeconds`);
  number(fields.level, `${path}.level`, 0, 1000);
  count(fields.badges, `${path}.badges`);
  for (const [index, badge] of list(
    fields.badgeList,
    `${path}.badgeList`,
    MAX_BADGE_LIST,
  ).entries()) {
    const at = `${path}.badgeList[${index}]`;
    const entry = object(badge, at, ['imageUrl', 'description']);
    requirePictureUrl(entry.imageUrl, `${at}.imageUrl`, 'badge');
    text(entry.description, `${at}.description`, MAX_TEXT, 0);
  }
  nullable(fields.coverUrl, (url) => requirePictureUrl(url, `${path}.coverUrl`, 'cover'));
  nullable(fields.countryName, (name) => text(name, `${path}.countryName`, MAX_NAME, 0));
  const months = list(fields.monthlyPlayCounts, `${path}.monthlyPlayCounts`, 1200);
  for (const [index, month] of months.entries()) {
    const at = `${path}.monthlyPlayCounts[${index}]`;
    const entry = object(month, at, ['month', 'count']);
    pattern(entry.month, `${at}.month`, /^\d{4}-\d{2}$/, 'a month YYYY-MM');
    count(entry.count, `${at}.count`);
  }
  time(fields.fetchedAt, `${path}.fetchedAt`);
  return userId;
}

/** Checks a list of scores; returns their players' ids. */
export function checkScores(value: unknown, path: string): number[] {
  return list(value, path, MAX_SCORES).map((score, index) =>
    checkScore(score, `${path}[${index}]`),
  );
}

/** Throws `Invalid` at the first entry of `value` that is not a `PictureRef`, or an address listed twice. */
function checkPictureRefs(value: unknown, path: string): void {
  const pictures = list(value, path, MAX_PICTURES);
  const urls = new Set<string>();
  for (const [index, picture] of pictures.entries()) {
    const at = `${path}[${index}]`;
    const fields = object(picture, at, ['url', 'sha256']);
    const url = text(fields.url, `${at}.url`, 2100);
    if (!isWebsitePictureUrl(url)) fail(`${at}.url`, 'a picture of the website’s image hosts');
    if (urls.has(url)) fail(`${at}.url`, 'an address not listed before');
    urls.add(url);
    pattern(fields.sha256, `${at}.sha256`, SHA256_HEX, 'a SHA-256 in lower-case hex');
  }
}

/** Whether `text` is the JSON of a mods filter as {@link ExportBoard.filter} writes it. */
function isFilterText(text: string): boolean {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return false;
  }
  if (!isPlainObject(parsed)) return false;
  const { mode, combos, hd, sd, pf } = parsed;
  if (!(MODS_MODES as readonly unknown[]).includes(mode)) return false;
  if (!Array.isArray(combos) || !combos.every((combo) => typeof combo === 'string')) return false;
  if (typeof hd !== 'boolean' || typeof sd !== 'boolean' || typeof pf !== 'boolean') return false;
  // Written as `effectiveModsFilter` gives it: nothing a mode does not use.
  const filter = { mode, combos, hd, sd, pf } as Parameters<typeof effectiveModsFilter>[0];
  return JSON.stringify(effectiveModsFilter(filter)) === text;
}

/**
 * Throws `Invalid` at the first board of `value` that is not right; returns the players on the
 * boards' scores. A board is kept once for a filter (and, for a filtered board, an order).
 */
function checkBoards(value: unknown, path: string): Set<number> {
  const boards = list(value, path, MAX_EXPORT_BOARDS);
  const seen = new Set<string>();
  const players = new Set<number>();
  for (const [index, entry] of boards.entries()) {
    const at = `${path}[${index}]`;
    const fields = object(entry, at, ['filter', 'order', 'scores', 'incomplete', 'limits']);
    const filter = text(fields.filter, `${at}.filter`, 512);
    if (!isFilterText(filter)) fail(`${at}.filter`, 'a mods filter');
    const global = (JSON.parse(filter) as { mode: string }).mode === 'global';
    if (global ? fields.order !== null : fields.order !== 'pp' && fields.order !== 'score') {
      fail(`${at}.order`, global ? 'null for the global leaderboard' : 'pp or score');
    }
    const key = `${filter}|${String(fields.order)}`;
    if (seen.has(key)) fail(`${at}.filter`, 'a filter and order not listed before');
    seen.add(key);
    for (const user of nullable(fields.scores, (scores) => checkScores(scores, `${at}.scores`)) ??
      []) {
      players.add(user);
    }
    boolean(fields.incomplete, `${at}.incomplete`);
    checkScores(fields.limits, `${at}.limits`);
  }
  return players;
}

/** Throws `Invalid` at the first field of `value` that is not right for an `ExportOnline`. */
export function checkExportOnline(value: unknown, path: string): void {
  const fields = object(value, path, [
    'beatmap',
    'boards',
    'player',
    'topPlays',
    'avatars',
    'pictures',
  ]);
  nullable(fields.beatmap, (beatmap) => checkBeatmap(beatmap, `${path}.beatmap`));
  const players = checkBoards(fields.boards, `${path}.boards`);
  const player = nullable(fields.player, (user) => checkUser(user, `${path}.player`));
  if (player !== null) players.add(player);
  nullable(fields.topPlays, (scores) => checkScores(scores, `${path}.topPlays`));
  checkAvatarRefs(fields.avatars, `${path}.avatars`);
  for (const [index, avatar] of (fields.avatars as AvatarRef[]).entries()) {
    if (!players.has(avatar.userId)) {
      fail(`${path}.avatars[${index}].userId`, 'a player of the leaderboard or the player');
    }
  }
  checkPictureRefs(fields.pictures, `${path}.pictures`);
  const named = namedPictures(
    fields.player as OsuUser | null,
    fields.topPlays as OsuScore[] | null,
  );
  for (const [index, picture] of (fields.pictures as PictureRef[]).entries()) {
    if (!named.has(picture.url)) {
      fail(`${path}.pictures[${index}].url`, 'a picture the player or their best scores name');
    }
  }
}

/** The pictures a player's profile and best scores name (their cover, badges, beatmap covers). */
function namedPictures(player: OsuUser | null, topPlays: readonly OsuScore[] | null): Set<string> {
  const urls = new Set<string>();
  if (player?.coverUrl != null) urls.add(player.coverUrl);
  for (const badge of player?.badgeList ?? []) urls.add(badge.imageUrl);
  for (const score of topPlays ?? []) {
    if (score.beatmap?.coverUrl != null) urls.add(score.beatmap.coverUrl);
  }
  return urls;
}
