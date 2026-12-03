/**
 * The player values a clip can show in place of what the replay and the osu! website say: the
 * name, the pictures, the country and the figures of the player's profile. A clip stores only the
 * values its user typed (`PlayerOverrides`); a field it does not have follows the data. The
 * overrides belong to the clip they are stored on (or to the thumbnail's design): editing one
 * clip changes no other, a layout preset does not keep them, and splitting a clip copies them.
 *
 * Which fields a clip offers is decided by the player names its style reads (`player.name`,
 * `player.avatar`…), see `playerFieldsOfNames`, so a style of a pack is covered without a list of
 * styles.
 */

import { ASSET_KEY } from '../asset-refs.ts';
import type { AssetRef } from '../asset-refs.ts';
import { fail, integer, number, object, oneOf, pattern, text } from '../field-checks.ts';
import type { Fields } from '../field-checks.ts';

/**
 * How a picture of the user's sits in the frame the style draws: the picture covers the frame (as
 * CSS `object-fit: cover` would), is scaled up by `scale` (1 to 4) and moved by `x` and `y` (-1 to
 * 1: the share of the part that overflows the frame, so that the picture always covers it).
 */
export interface PictureFrame {
  x: number;
  y: number;
  scale: number;
}

/** The framing a picture starts with: filling the frame, centred. */
export const DEFAULT_PICTURE_FRAME: Readonly<PictureFrame> = Object.freeze({
  x: 0,
  y: 0,
  scale: 1,
});

/**
 * Where a picture of `picture` pixels lies in a frame of `frame` pixels (its top left, from the
 * frame's, and its size): covering the frame, scaled up by the framing's scale and moved by its
 * offsets. The one geometry the cards, the elements, the thumbnail and the inspector draw a framed
 * picture by.
 */
export function framedPictureRect(
  frame: Readonly<{ w: number; h: number }>,
  picture: Readonly<{ w: number; h: number }>,
  framing: Readonly<PictureFrame>,
): { x: number; y: number; w: number; h: number } {
  const factor = Math.max(frame.w / picture.w, frame.h / picture.h) * framing.scale;
  const w = picture.w * factor;
  const h = picture.h * factor;
  return {
    x: (frame.w - w) * (0.5 + framing.x / 2),
    y: (frame.h - h) * (0.5 + framing.y / 2),
    w,
    h,
  };
}

/** Limits of {@link PictureFrame}. */
export const PICTURE_FRAME_LIMITS = Object.freeze({
  offset: Object.freeze({ min: -1, max: 1 }),
  scale: Object.freeze({ min: 1, max: 4 }),
});

/**
 * A picture the user chose, under the frame the style draws (the frame is a mask over it). `asset`
 * null: no picture at all (the initial of the name is drawn, as for a player who has none).
 */
export interface FramedPicture {
  asset: AssetRef | null;
  frame: PictureFrame;
}

/** The kinds of file a framed picture can be (still pictures). */
export const PLAYER_PICTURE_TYPES = ['png', 'jpeg', 'webp'] as const;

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
  /** The play's place on the board the clip ranks it among (a card); null: none. */
  place?: number | null;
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
  'place',
] as const;
export type PlayerField = (typeof PLAYER_FIELDS)[number];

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
});

/** A country code: two upper-case letters. */
const COUNTRY_CODE = /^[A-Z]{2}$/;

/** Throws `Invalid` at the first field of `value` that is not a framed picture. */
function checkFramedPicture(value: unknown, path: string): void {
  const fields = object(value, path, ['asset', 'frame']);
  if (fields.asset !== null) {
    const asset = object(fields.asset, `${path}.asset`, ['sha256', 'type', 'name']);
    pattern(asset.sha256, `${path}.asset.sha256`, ASSET_KEY, 'a SHA-256 or link key');
    oneOf(asset.type, `${path}.asset.type`, PLAYER_PICTURE_TYPES);
    text(asset.name, `${path}.asset.name`, 255, 0);
  }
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
  const fields: Fields = object(value, path, [], PLAYER_FIELDS);
  if (Object.keys(fields).length === 0) fail(path, 'left out when it has no field');
  const { rank, place, pp, accuracy, level, playCount, playTime } = PLAYER_LIMITS;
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
}

/** The files the framed pictures of `player` name (none for a picture that is switched off). */
export function playerPictures(player: Readonly<PlayerOverrides> | undefined): AssetRef[] {
  const found: AssetRef[] = [];
  for (const field of PICTURE_FIELDS) {
    const picture = player?.[field as 'avatar' | 'cover'];
    if (picture?.asset != null) found.push(picture.asset);
  }
  return found;
}

/** The fields `player` overrides, in the inspector's order. */
export function overriddenFields(player: Readonly<PlayerOverrides> | undefined): PlayerField[] {
  return PLAYER_FIELDS.filter((field) => player !== undefined && Object.hasOwn(player, field));
}

// ---- Which fields a style reads ----------------------------------------------------------

/**
 * The field each name of a play's or a card's values stands for, by the name before any suffix:
 * `player.name` and its text `player.name.text` are the name. A name that is not here is not a
 * player value that can be overridden (`player.badges`, `player.monthlyPlays`…).
 */
const NAME_FIELDS: Readonly<Record<string, PlayerField>> = Object.freeze({
  'player.name': 'name',
  'player.avatar': 'avatar',
  'player.country': 'country',
  'player.countryName': 'country',
  'player.globalRank': 'globalRank',
  'player.countryRank': 'countryRank',
  'player.pp': 'pp',
  'player.accuracy': 'accuracy',
  'player.level': 'level',
  'player.playCount': 'playCount',
  'player.playTime': 'playTime',
  'player.cover': 'cover',
  'online.leaderboardRank': 'place',
});

/** The fields the names `names` read (each a name of the values of a play or a card), in the inspector's order. */
export function playerFieldsOfNames(names: Iterable<string>): PlayerField[] {
  const found = new Set<PlayerField>();
  for (const name of names) {
    // `player.name.text` is the text of `player.name`.
    const field = NAME_FIELDS[name] ?? NAME_FIELDS[name.replace(/\.text$/, '')];
    if (field !== undefined) found.add(field);
  }
  return PLAYER_FIELDS.filter((field) => found.has(field));
}

/** The names a text with tokens (`{player}`, `{player.pp}`) reads, as the names of the values. */
export function playerNamesInText(template: string): string[] {
  const names: string[] = [];
  for (const [, token] of template.matchAll(/\{([A-Za-z.]+)\}/g)) {
    // The short tokens of the player's name and of the play's place on the board.
    names.push(
      token === 'player' ? 'player.name' : token === 'rank' ? 'online.leaderboardRank' : token!,
    );
  }
  return names;
}
