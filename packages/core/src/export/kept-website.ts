/**
 * The osu! website's data of a play as a project keeps it (`website`): the answers as they came,
 * each with its date, and the pictures by the SHA-256 of their bytes. A later version only adds
 * optional fields, so that what is stored is always read.
 */

import { SHA256_HEX } from '../asset-refs.ts';
import type { AvatarRef, PictureRef } from '../asset-refs.ts';
import type { OsuBeatmap, OsuScore, OsuUser } from '../api-osu.ts';
import { OTHER_PLAYS } from '../edit/edit-timeline.ts';
import type { OtherPlay } from '../edit/edit-timeline.ts';
import {
  fail,
  firstProblem,
  integer,
  list,
  number,
  object,
  oneOf,
  pattern,
  text,
} from '../field-checks.ts';
import { isWebsitePictureUrl } from '../osu-api/picture-url.ts';
import { checkBeatmap, checkScores, checkUser } from './online.ts';

/** What the website answered at `fetchedAt`; a null `value`: it has no such thing. */
export interface KeptPart<T> {
  value: T | null;
  fetchedAt: number;
}

/** The answer of one leaderboard request: the scores with exactly `mods` (none: all). */
export interface KeptBoard {
  mods: string[];
  /** Null: the website has no leaderboard. */
  scores: OsuScore[] | null;
  fetchedAt: number;
}

/** What is of one play's player alone; a part is absent where the website has not answered. */
export interface KeptOfPlayer {
  player?: KeptPart<OsuUser>;
  topPlays?: KeptPart<OsuScore[]>;
}

export interface KeptOfPlay extends KeptOfPlayer {
  play: OtherPlay;
}

/** `player` and `topPlays` are the first play's. */
export interface KeptWebsite extends KeptOfPlayer {
  /** Absent: the website has not answered. */
  beatmap?: KeptPart<OsuBeatmap>;
  /** Of the plays besides the first; absent where nothing is kept of them. */
  others?: KeptOfPlay[];
  boards: KeptBoard[];
  avatars: AvatarRef[];
  pictures: PictureRef[];
}

export const MAX_KEPT_BOARDS = 128;
/** Of profile pictures, and again of the other pictures. */
export const MAX_KEPT_PICTURES = 1000;

/**
 * The project's own player, as the list of players looked up before takes it: one of the players
 * it lists and fills from.
 */
export interface KeptPlayer {
  user: OsuUser;
  fetchedAt: number;
  /** The player's kept pictures, by address. */
  pictures: PictureRef[];
}

/** Times: ms since 1970, up to the year 5000. */
const MAX_TIME = 1e14;
const MAX_MODS = 16;

function time(value: unknown, path: string): void {
  number(value, path, 0, MAX_TIME);
}

function checkPart(value: unknown, path: string, check: (value: unknown, path: string) => void) {
  const fields = object(value, path, ['value', 'fetchedAt']);
  if (fields.value !== null) check(fields.value, `${path}.value`);
  time(fields.fetchedAt, `${path}.fetchedAt`);
}

function checkBoards(value: unknown, path: string): void {
  const seen = new Set<string>();
  for (const [index, entry] of list(value, path, MAX_KEPT_BOARDS).entries()) {
    const at = `${path}[${index}]`;
    const fields = object(entry, at, ['mods', 'scores', 'fetchedAt']);
    const mods = list(fields.mods, `${at}.mods`, MAX_MODS).map((mod) =>
      pattern(mod, `${at}.mods`, /^[A-Z0-9]{2,4}$/, 'mod acronyms'),
    );
    const key = keptBoardKey(mods);
    if (seen.has(key)) fail(`${at}.mods`, 'mods not listed before');
    seen.add(key);
    if (fields.scores !== null) checkScores(fields.scores, `${at}.scores`);
    time(fields.fetchedAt, `${at}.fetchedAt`);
  }
}

/** The mods of a leaderboard request as one text, the same in any order. */
export function keptBoardKey(mods: readonly string[]): string {
  return [...mods].sort().join(',');
}

function checkAvatars(value: unknown, path: string): void {
  const players = new Set<number>();
  for (const [index, entry] of list(value, path, MAX_KEPT_PICTURES).entries()) {
    const at = `${path}[${index}]`;
    const fields = object(entry, at, ['userId', 'sha256']);
    const userId = integer(fields.userId, `${at}.userId`, 1, Number.MAX_SAFE_INTEGER);
    if (players.has(userId)) fail(`${at}.userId`, 'a player not listed before');
    players.add(userId);
    pattern(fields.sha256, `${at}.sha256`, SHA256_HEX, 'a SHA-256 in lower-case hex');
  }
}

/** Throws `Invalid` unless `value` lists pictures of the website's image hosts, each address once. */
function checkPictures(value: unknown, path: string): void {
  const urls = new Set<string>();
  for (const [index, entry] of list(value, path, MAX_KEPT_PICTURES).entries()) {
    const at = `${path}[${index}]`;
    const fields = object(entry, at, ['url', 'sha256']);
    const url = text(fields.url, `${at}.url`, 2100);
    if (!isWebsitePictureUrl(url)) fail(`${at}.url`, 'a picture of the website’s image hosts');
    if (urls.has(url)) fail(`${at}.url`, 'an address not listed before');
    urls.add(url);
    pattern(fields.sha256, `${at}.sha256`, SHA256_HEX, 'a SHA-256 in lower-case hex');
  }
}

function checkOfPlayer({ player, topPlays }: Record<string, unknown>, path: string): void {
  if (player !== undefined) checkPart(player, `${path}.player`, checkUser);
  if (topPlays !== undefined) checkPart(topPlays, `${path}.topPlays`, checkScores);
}

function checkOthers(value: unknown, path: string): void {
  const seen = new Set<OtherPlay>();
  for (const [index, entry] of list(value, path, OTHER_PLAYS.length).entries()) {
    const at = `${path}[${index}]`;
    const fields = object(entry, at, ['play'], ['player', 'topPlays']);
    const play = oneOf<OtherPlay>(fields.play, `${at}.play`, OTHER_PLAYS);
    if (seen.has(play)) fail(`${at}.play`, 'a play not listed before');
    seen.add(play);
    checkOfPlayer(fields, at);
  }
}

function checkKeptWebsite(value: unknown, path: string): void {
  const fields = object(
    value,
    path,
    ['boards', 'avatars', 'pictures'],
    ['beatmap', 'player', 'topPlays', 'others'],
  );
  if (fields.beatmap !== undefined) checkPart(fields.beatmap, `${path}.beatmap`, checkBeatmap);
  checkOfPlayer(fields, path);
  if (fields.others !== undefined) checkOthers(fields.others, `${path}.others`);
  checkBoards(fields.boards, `${path}.boards`);
  checkAvatars(fields.avatars, `${path}.avatars`);
  checkPictures(fields.pictures, `${path}.pictures`);
}

/** The kept data stored as `value`; null when it is not. */
export function readKeptWebsite(value: unknown): KeptWebsite | null {
  const problem = firstProblem(() => {
    checkKeptWebsite(value, 'website');
  });
  return problem === null ? (value as KeptWebsite) : null;
}

export function isKeptPlayer(value: unknown): value is KeptPlayer {
  const problem = firstProblem(() => {
    const fields = object(value, 'kept', ['user', 'fetchedAt', 'pictures']);
    checkUser(fields.user, 'kept.user');
    time(fields.fetchedAt, 'kept.fetchedAt');
    checkPictures(fields.pictures, 'kept.pictures');
  });
  return problem === null;
}
