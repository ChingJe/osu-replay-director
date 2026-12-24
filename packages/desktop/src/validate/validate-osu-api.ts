/**
 * Request checks of the osu! API channels (`OsuApiChannels` in `@ord/core`). Ids are positive
 * integers, the secret is checked for its length only (it is never logged), mod filters are
 * upper-case acronyms.
 */
import {
  MAX_PICTURES_PER_REQUEST,
  MAX_READ_GROUP_LENGTH,
  isKeptPlayer,
  MAX_READ_WITHIN_MS,
  PLAYER_COPY_PICTURES,
  isMd5Hex,
  isPlainObject,
} from '@ord/core';
import type { OsuApiChannels, ReadTerms } from '@ord/core';
import { hasExactKeys, isEmptyRequest, isIntegerIn, isText } from './request-shapes.ts';

/** Largest id accepted for users, beatmaps and scores (the website's ids are far smaller). */
const MAX_ID = Number.MAX_SAFE_INTEGER;
/** Longest client secret accepted (the website's are 40 characters). */
const MAX_SECRET_LENGTH = 200;
/** Longest pasted score link. */
const MAX_LINK_LENGTH = 2048;
/** Most mods in a leaderboard filter. */
const MAX_FILTER_MODS = 16;
/** Longest picture address taken (the store refuses any not on the image host). */
const MAX_PICTURE_URL_LENGTH = 2048;

/** The addresses of one request for website pictures. */
export function isPictureUrls(urls: unknown): boolean {
  return (
    Array.isArray(urls) &&
    urls.length <= MAX_PICTURES_PER_REQUEST &&
    urls.every((url) => isText(url, MAX_PICTURE_URL_LENGTH))
  );
}

/** Whether `value` has exactly the keys `keys` and, where its caller says so, those of `terms`. */
function hasReadKeys(
  value: unknown,
  keys: readonly string[],
  terms: readonly (keyof ReadTerms)[] = ['allowExpired', 'withinMs', 'refresh', 'group'],
): value is Record<string, unknown> {
  if (!isPlainObject(value)) return false;
  const said = terms.filter((term) => Object.hasOwn(value, term));
  return (
    hasExactKeys(value, [...keys, ...said]) &&
    (!said.includes('allowExpired') || typeof value.allowExpired === 'boolean') &&
    (!said.includes('withinMs') || isIntegerIn(value.withinMs, 0, MAX_READ_WITHIN_MS)) &&
    (!said.includes('refresh') || typeof value.refresh === 'boolean') &&
    (!said.includes('group') || isText(value.group, MAX_READ_GROUP_LENGTH))
  );
}

function isUserRequest(value: unknown): boolean {
  return hasReadKeys(value, ['userId']) && isIntegerIn(value.userId, 1, MAX_ID);
}

/** A player's name as the website allows them: letters, digits, spaces, `_`, `-`, `[`, `]`. */
function isUsernameRequest(value: unknown): boolean {
  return (
    hasReadKeys(value, ['username']) &&
    typeof value.username === 'string' &&
    /^[A-Za-z0-9 _\-[\]]{1,32}$/.test(value.username)
  );
}

/** A secret of printable characters only (no spaces or control characters). */
function isSecret(value: unknown): boolean {
  return isText(value, MAX_SECRET_LENGTH) && /^[\x21-\x7e]+$/.test(value);
}

function isScoreLink(value: unknown): boolean {
  return (
    hasExactKeys(value, ['kind', 'id']) &&
    (value.kind === 'score' || value.kind === 'legacy') &&
    isIntegerIn(value.id, 1, MAX_ID)
  );
}

const LEADERBOARD_KEYS = ['beatmapId', 'mods', 'limit'] as const;

/** The arguments of a leaderboard: a beatmap, the mods the scores must have, how many. */
function isLeaderboard({ beatmapId, mods, limit }: Record<string, unknown>): boolean {
  return (
    isIntegerIn(beatmapId, 1, MAX_ID) &&
    isIntegerIn(limit, 1, 100) &&
    Array.isArray(mods) &&
    mods.length <= MAX_FILTER_MODS &&
    mods.every((mod) => typeof mod === 'string' && /^[A-Z0-9]{2,4}$/.test(mod)) &&
    new Set(mods).size === mods.length
  );
}

/** Which of a player's pictures to copy: each kind at most once. */
function isPictureKinds(value: unknown): boolean {
  return (
    Array.isArray(value) &&
    value.every((kind) => (PLAYER_COPY_PICTURES as readonly unknown[]).includes(kind)) &&
    new Set(value).size === value.length
  );
}

export const OSU_API_VALIDATORS: {
  readonly [C in keyof OsuApiChannels]: (request: unknown) => boolean;
} = {
  'osuApi.status': isEmptyRequest,
  'osuApi.connect': (value) =>
    hasExactKeys(value, ['clientId', 'clientSecret']) &&
    isIntegerIn(value.clientId, 1, MAX_ID) &&
    isSecret(value.clientSecret),
  'osuApi.test': isEmptyRequest,
  'osuApi.disconnect': isEmptyRequest,
  'osuApi.beatmap': (value) => hasReadKeys(value, ['md5']) && isMd5Hex(value.md5),
  'osuApi.cachedBeatmap': (value) => hasExactKeys(value, ['md5']) && isMd5Hex(value.md5),
  'osuApi.leaderboard': (value) => hasReadKeys(value, LEADERBOARD_KEYS) && isLeaderboard(value),
  'osuApi.cachedLeaderboard': (value) =>
    hasExactKeys(value, LEADERBOARD_KEYS) && isLeaderboard(value),
  'osuApi.user': (value) => isUserRequest(value) || isUsernameRequest(value),
  'osuApi.userBest': (value) =>
    hasReadKeys(value, ['userId', 'limit']) &&
    isIntegerIn(value.userId, 1, MAX_ID) &&
    isIntegerIn(value.limit, 1, 100),
  'osuApi.dropReads': (value) =>
    hasExactKeys(value, ['group']) && isText(value.group, MAX_READ_GROUP_LENGTH),
  'osuApi.pictures': (value) =>
    hasReadKeys(value, ['urls'], ['withinMs']) && isPictureUrls(value.urls),
  'osuApi.scoreLink': (value) =>
    hasExactKeys(value, ['link']) && isText(value.link, MAX_LINK_LENGTH),
  'osuApi.downloadReplay': (value) => hasExactKeys(value, ['score']) && isScoreLink(value.score),
  'osuApi.knownPlayers': (value) =>
    isEmptyRequest(value) || (hasExactKeys(value, ['kept']) && isKeptPlayer(value.kept)),
  'osuApi.copyPlayer': (value) =>
    (hasExactKeys(value, ['userId', 'pictures']) ||
      (hasExactKeys(value, ['userId', 'pictures', 'kept']) && isKeptPlayer(value.kept))) &&
    isIntegerIn(value.userId, 1, MAX_ID) &&
    isPictureKinds(value.pictures),
};
