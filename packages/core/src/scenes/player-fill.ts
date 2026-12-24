/** The values a clip stores when a player looked up before is filled in: a copy, not a link. */

import type { OsuUser } from '../api-osu.ts';
import { MAX_ASSETS } from '../asset-refs.ts';
import type { AssetRef } from '../asset-refs.ts';
import { DEFAULT_PICTURE_FRAME } from '../styles/picture-frame.ts';
import { PLAYER_LIST_LIMITS } from '../styles/player-lists.ts';
import type { PlayerBadges, PlayerMonthly } from '../styles/player-lists.ts';
import { PLAYER_LIMITS } from '../styles/player-overrides.ts';
import type { FramedPicture, PlayerField, PlayerOverrides } from '../styles/player-overrides.ts';

/** A player looked up before, with those of their pictures that are files of the library. */
export interface FoundPlayer {
  readonly user: Readonly<OsuUser>;
  readonly avatar: AssetRef | null;
  readonly cover: AssetRef | null;
  readonly badges: readonly { readonly picture: AssetRef; readonly description: string }[];
}

/** The fields a fill replaces. The place and the pp gain are the play's, not the player's. */
export const FILLED_PLAYER_FIELDS = [
  'name',
  'avatar',
  'country',
  'globalRank',
  'countryRank',
  'pp',
  'accuracy',
  'level',
  'playCount',
  'playTime',
  'cover',
  'badges',
  'monthly',
] as const satisfies readonly PlayerField[];

const HOUR = 3600;

/** `text` at most `limit` long, never cut inside a character. */
function cut(text: string, limit: number): string {
  let kept = '';
  for (const character of text.replaceAll('\0', '')) {
    if (kept.length + character.length > limit) break;
    kept += character;
  }
  return kept;
}

function within(value: number | null, limits: { min: number; max: number }): number | null {
  return value !== null && value >= limits.min && value <= limits.max ? value : null;
}

function whole(value: number | null, limits: { min: number; max: number }): number | null {
  return value !== null && Number.isInteger(value) ? within(value, limits) : null;
}

function framed(asset: AssetRef | null): FramedPicture {
  return { asset, frame: { ...DEFAULT_PICTURE_FRAME } };
}

function monthsOf(user: Readonly<OsuUser>): PlayerMonthly {
  const { min, max } = PLAYER_LIST_LIMITS.count;
  const newest = user.monthlyPlayCounts
    .filter(({ month }) => /^\d{4}-(?:0[1-9]|1[0-2])$/.test(month))
    .sort((a, b) => (a.month < b.month ? -1 : 1))
    .slice(-PLAYER_LIST_LIMITS.months);
  return Object.fromEntries(
    newest.map(({ month, count }) => [month, Math.min(max, Math.max(min, Math.floor(count)))]),
  );
}

function badgesOf(found: Readonly<FoundPlayer>): PlayerBadges {
  const added = found.badges.slice(0, PLAYER_LIST_LIMITS.addedBadges).map((badge, index) => ({
    id: `filled-${index + 1}`,
    picture: badge.picture,
    label: cut(badge.description, PLAYER_LIST_LIMITS.badgeLabel),
  }));
  const { max } = PLAYER_LIST_LIMITS.count;
  const unlisted = whole(found.user.badges - added.length, { min: 1, max });
  return { removed: [], added, ...(unlisted === null ? {} : { unlisted }) };
}

/**
 * The values of `found` as a clip stores them. A value the player has not is written as none
 * where the field has one, and is left out where it has not.
 */
export function filledPlayer(found: Readonly<FoundPlayer>): PlayerOverrides {
  const { user } = found;
  const { rank, pp, accuracy, level, playCount, playTime } = PLAYER_LIMITS;
  const values: PlayerOverrides = {
    country:
      user.countryCode !== null && /^[A-Z]{2}$/.test(user.countryCode) ? user.countryCode : null,
    globalRank: whole(user.globalRank, rank),
    countryRank: whole(user.countryRank, rank),
    avatar: framed(found.avatar),
    cover: framed(found.cover),
    ownBadgesOnly: true,
    ownMonthlyOnly: true,
  };
  const name = cut(user.username, PLAYER_LIMITS.name);
  if (name !== '') values.name = name;
  const numbers = {
    pp: within(user.pp, pp),
    accuracy: within(user.accuracy, accuracy),
    level: within(user.level, level),
    playCount: whole(user.playCount, playCount),
    playTime: whole(Math.floor(user.playTimeSeconds / HOUR), playTime),
  };
  for (const [field, value] of Object.entries(numbers)) {
    if (value !== null) values[field as keyof typeof numbers] = value;
  }
  const badges = badgesOf(found);
  if (badges.added.length > 0 || badges.unlisted !== undefined) values.badges = badges;
  const monthly = monthsOf(user);
  if (Object.keys(monthly).length > 0) values.monthly = monthly;
  return values;
}

/**
 * `found` without the pictures a project has no room for, the avatar first in line, then the
 * cover, then the badges; `used` is the files the project names already. `left` counts the
 * pictures left out.
 */
export function foundPlayerWithin(
  found: Readonly<FoundPlayer>,
  used: ReadonlySet<string>,
): { found: FoundPlayer; left: number } {
  const named = new Set(used);
  let left = 0;
  const fits = (asset: AssetRef): boolean => {
    if (!named.has(asset.sha256)) {
      if (named.size >= MAX_ASSETS) {
        left++;
        return false;
      }
      named.add(asset.sha256);
    }
    return true;
  };
  const avatar = found.avatar !== null && fits(found.avatar) ? found.avatar : null;
  const cover = found.cover !== null && fits(found.cover) ? found.cover : null;
  const badges = found.badges.filter((badge) => fits(badge.picture));
  return { found: { user: found.user, avatar, cover, badges }, left };
}
