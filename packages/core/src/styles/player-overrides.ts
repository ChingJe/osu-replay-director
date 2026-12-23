/**
 * The player values a clip can show in place of what the replay and the osu! website say: the
 * name, the pictures, the country and the figures of the player's profile. A clip stores only the
 * values its user typed (`PlayerOverrides`); a field it does not have follows the data. The
 * overrides belong to the clip they are stored on (or to the thumbnail's design): editing one
 * clip changes no other, a layout preset does not keep them, and splitting a clip copies them.
 *
 * Which fields a clip offers is decided by the player names its style reads (`player.name`,
 * `player.avatar`…), see `playerFieldsOfNames` (`player-names.ts`), so a style of a pack is covered without a list of
 * styles.
 */

import type { AssetRef } from '../asset-refs.ts';
import { fail, integer, number, object, pattern, text } from '../field-checks.ts';
import type { Fields } from '../field-checks.ts';
import {
  badgePictures,
  checkPictureAsset,
  checkPlayerBadges,
  checkPlayerMonthly,
} from './player-lists.ts';
import type { PlayerBadges, PlayerMonthly } from './player-lists.ts';
import { PICTURE_FRAME_LIMITS } from './picture-frame.ts';
import type { PictureFrame } from './picture-frame.ts';

export { PLAYER_PICTURE_TYPES } from './player-lists.ts';

/**
 * A picture the user chose, under the frame the style draws (the frame is a mask over it). `asset`
 * null: no picture at all (the initial of the name is drawn, as for a player who has none).
 */
export interface FramedPicture {
  asset: AssetRef | null;
  frame: PictureFrame;
}

/** The player values of one clip that differ from the data; a field not present follows the data. */
export interface PlayerOverrides {
  /** The name written for the player. */
  name?: string;
  avatar?: FramedPicture;
  /** An ISO 3166-1 alpha-2 code, upper case; null: no country. */
  country?: string | null;
  /** Ranks on the website; null: none. */
  globalRank?: number | null;
  countryRank?: number | null;
  /** The pp of the player's profile before this play. */
  pp?: number;
  /** The profile's ranked accuracy, 0–1. */
  accuracy?: number;
  level?: number;
  playCount?: number;
  /** Hours played. */
  playTime?: number;
  /** The picture across the top of the profile (a card). */
  cover?: FramedPicture;
  /** The website's badges to leave off, and the user's own. */
  badges?: PlayerBadges;
  /** The plays per month, the counts typed for some months. */
  monthly?: PlayerMonthly;
  /** The clip's badges are all there are: none of the website's, and not its number of them. */
  ownBadgesOnly?: true;
  /** As `ownBadgesOnly`, for the plays per month. */
  ownMonthlyOnly?: true;
  /** The play's place on the board the clip ranks it among (a card); null: none. */
  place?: number | null;
  /** The pp this play adds to the player's total (a card); typed, it is shown as it is. */
  ppGain?: number;
}

/** Every field, in the order the inspector lists them. */
export const PLAYER_FIELDS = [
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
  'place',
  'ppGain',
] as const;
export type PlayerField = (typeof PLAYER_FIELDS)[number];

/** The mark that goes with a list: stored beside it, and taken away with it. */
export const OWN_ONLY_MARKS = Object.freeze({
  badges: 'ownBadgesOnly',
  monthly: 'ownMonthlyOnly',
} as const satisfies Partial<Record<PlayerField, keyof PlayerOverrides>>);

/** Whether `player` has a value of its own for `field`: its entries, or its mark. */
export function hasPlayerValue(
  player: Readonly<PlayerOverrides> | undefined,
  field: PlayerField,
): boolean {
  if (player === undefined) return false;
  const marks: Partial<Record<PlayerField, keyof PlayerOverrides>> = OWN_ONLY_MARKS;
  const mark = marks[field];
  return Object.hasOwn(player, field) || (mark !== undefined && player[mark] === true);
}

/** The fields that hold a framed picture. */
export const PICTURE_FIELDS: readonly PlayerField[] = ['avatar', 'cover'];

/** Whether `field` holds a framed picture. */
export function isPictureField(field: PlayerField): field is 'avatar' | 'cover' {
  return PICTURE_FIELDS.includes(field);
}

/** The fields that hold a whole number or none (a rank, a place). */
export const NULLABLE_NUMBER_FIELDS: readonly PlayerField[] = [
  'globalRank',
  'countryRank',
  'place',
];

/** What each field may hold (the limits of the stored values). */
export const PLAYER_LIMITS = Object.freeze({
  name: 40,
  rank: Object.freeze({ min: 1, max: 99_999_999 }),
  place: Object.freeze({ min: 1, max: 9_999 }),
  pp: Object.freeze({ min: 0, max: 100_000 }),
  accuracy: Object.freeze({ min: 0, max: 1 }),
  level: Object.freeze({ min: 0, max: 9_999 }),
  playCount: Object.freeze({ min: 0, max: 999_999_999 }),
  playTime: Object.freeze({ min: 0, max: 99_999 }),
  ppGain: Object.freeze({ min: 0, max: 100_000 }),
});

/** A country code: two upper-case letters. */
const COUNTRY_CODE = /^[A-Z]{2}$/;

/** Throws `Invalid` at the first field of `value` that is not a framed picture. */
export function checkFramedPicture(value: unknown, path: string): void {
  const fields = object(value, path, ['asset', 'frame']);
  if (fields.asset !== null) checkPictureAsset(fields.asset, `${path}.asset`);
  const frame = object(fields.frame, `${path}.frame`, ['x', 'y', 'scale']);
  const { offset, scale } = PICTURE_FRAME_LIMITS;
  number(frame.x, `${path}.frame.x`, offset.min, offset.max);
  number(frame.y, `${path}.frame.y`, offset.min, offset.max);
  number(frame.scale, `${path}.frame.scale`, scale.min, scale.max);
}

/** A whole number within the limits, or null. */
function checkRank(value: unknown, path: string, limits: { min: number; max: number }): void {
  if (value !== null) integer(value, path, limits.min, limits.max);
}

/**
 * Throws `Invalid` at the first field of `value` that is not a field of `PlayerOverrides`: only
 * the fields of the type, each of its kind and within its limits (nothing is filled in or
 * clamped), and at least one of them (an empty set of overrides is not stored).
 */
export function checkPlayerOverrides(value: unknown, path: string): void {
  const marks = Object.values(OWN_ONLY_MARKS);
  const fields: Fields = object(value, path, [], [...PLAYER_FIELDS, ...marks]);
  if (Object.keys(fields).length === 0) fail(path, 'left out when it has no field');
  for (const mark of marks) {
    if (fields[mark] !== undefined && fields[mark] !== true) {
      fail(`${path}.${mark}`, 'true or left out');
    }
  }
  const { rank, place, pp, accuracy, level, playCount, playTime, ppGain } = PLAYER_LIMITS;
  const at = (field: string): string => `${path}.${field}`;
  if (fields.name !== undefined) text(fields.name, at('name'), PLAYER_LIMITS.name);
  if (fields.avatar !== undefined) checkFramedPicture(fields.avatar, at('avatar'));
  if (fields.cover !== undefined) checkFramedPicture(fields.cover, at('cover'));
  if (fields.country !== undefined && fields.country !== null) {
    pattern(fields.country, at('country'), COUNTRY_CODE, 'a country code of two capital letters');
  }
  if (fields.globalRank !== undefined) checkRank(fields.globalRank, at('globalRank'), rank);
  if (fields.countryRank !== undefined) checkRank(fields.countryRank, at('countryRank'), rank);
  if (fields.place !== undefined) checkRank(fields.place, at('place'), place);
  if (fields.pp !== undefined) number(fields.pp, at('pp'), pp.min, pp.max);
  if (fields.accuracy !== undefined)
    number(fields.accuracy, at('accuracy'), accuracy.min, accuracy.max);
  if (fields.level !== undefined) number(fields.level, at('level'), level.min, level.max);
  if (fields.playCount !== undefined) {
    integer(fields.playCount, at('playCount'), playCount.min, playCount.max);
  }
  if (fields.playTime !== undefined) {
    integer(fields.playTime, at('playTime'), playTime.min, playTime.max);
  }
  if (fields.badges !== undefined) checkPlayerBadges(fields.badges, at('badges'));
  if (fields.monthly !== undefined) checkPlayerMonthly(fields.monthly, at('monthly'));
  if (fields.ppGain !== undefined) number(fields.ppGain, at('ppGain'), ppGain.min, ppGain.max);
}

/** The files the framed pictures of `player` name (none for a picture that is switched off). */
export function playerPictures(player: Readonly<PlayerOverrides> | undefined): AssetRef[] {
  const found: AssetRef[] = [];
  for (const field of PICTURE_FIELDS) {
    const picture = player?.[field as 'avatar' | 'cover'];
    if (picture?.asset != null) found.push(picture.asset);
  }
  found.push(...badgePictures(player?.badges));
  return found;
}

/** The fields `player` overrides, in the inspector's order. */
export function overriddenFields(player: Readonly<PlayerOverrides> | undefined): PlayerField[] {
  return PLAYER_FIELDS.filter((field) => hasPlayerValue(player, field));
}
