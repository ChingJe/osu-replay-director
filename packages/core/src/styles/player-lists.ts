/**
 * The two lists of a player's profile a clip can change: the badges (leave one of the website's
 * off, add a picture of the user's own) and the plays per month (a count typed for a month). Like
 * the other player values they belong to the clip they are stored on; what is not typed follows
 * the website, unless the clip is marked as showing its own alone.
 *
 * A badge of the website is named by the address of its picture, so that a badge keeps being left
 * off while the website lists the others in another order.
 */

import { ASSET_KEY } from '../asset-refs.ts';
import type { AssetRef } from '../asset-refs.ts';
import { fail, integer, list, object, oneOf, pattern, record, text } from '../field-checks.ts';
import type { Fields } from '../field-checks.ts';

/** The kinds of file a framed picture or a badge can be (still pictures). */
export const PLAYER_PICTURE_TYPES = ['png', 'jpeg', 'webp'] as const;

/** Throws `Invalid` unless `value` is a reference to a still picture of the library. */
export function checkPictureAsset(value: unknown, path: string): void {
  const asset = object(value, path, ['sha256', 'type', 'name']);
  pattern(asset.sha256, `${path}.sha256`, ASSET_KEY, 'a SHA-256 or link key');
  oneOf(asset.type, `${path}.type`, PLAYER_PICTURE_TYPES);
  text(asset.name, `${path}.name`, 255, 0);
}

/** A badge the user added: a picture of theirs under a short description. */
export interface AddedBadge {
  /** What the badge is called inside its clip. */
  id: string;
  picture: AssetRef;
  /** What the badge is for, as the profile writes it under the picture. */
  label: string;
}

/** The badges of a clip that differ from the website's. */
export interface PlayerBadges {
  /** The pictures (addresses) of the website's badges that are left off. */
  removed: string[];
  added: AddedBadge[];
  /** Badges the player has that are in neither list: they are only counted. */
  unlisted?: number;
}

/** The plays per month a clip typed, by month (`YYYY-MM`). */
export type PlayerMonthly = Record<string, number>;

/** What the lists may hold. */
export const PLAYER_LIST_LIMITS = Object.freeze({
  removedBadges: 32,
  addedBadges: 16,
  badgeLabel: 40,
  badgeAddress: 400,
  months: 600,
  count: Object.freeze({ min: 0, max: 999_999_999 }),
});

const BADGE_ID = /^[A-Za-z0-9_-]{1,24}$/;
/** A month: `YYYY-MM`. */
const MONTH_KEY = /^\d{4}-(?:0[1-9]|1[0-2])$/;

function checkAddedBadge(value: unknown, path: string): void {
  const fields = object(value, path, ['id', 'picture', 'label']);
  pattern(fields.id, `${path}.id`, BADGE_ID, 'letters, digits, - and _, up to 24');
  checkPictureAsset(fields.picture, `${path}.picture`);
  text(fields.label, `${path}.label`, PLAYER_LIST_LIMITS.badgeLabel, 0);
}

/**
 * Throws `Invalid` at the first field of `value` that is not part of `PlayerBadges`, and when it
 * changes nothing (an empty set is not stored).
 */
export function checkPlayerBadges(value: unknown, path: string): void {
  const fields: Fields = object(value, path, ['removed', 'added'], ['unlisted']);
  const removed = list(fields.removed, `${path}.removed`, PLAYER_LIST_LIMITS.removedBadges);
  const seen = new Set<string>();
  removed.forEach((address, index) => {
    text(address, `${path}.removed[${index}]`, PLAYER_LIST_LIMITS.badgeAddress);
    if (seen.has(address as string)) fail(`${path}.removed[${index}]`, 'different from the others');
    seen.add(address as string);
  });
  const added = list(fields.added, `${path}.added`, PLAYER_LIST_LIMITS.addedBadges);
  const ids = new Set<string>();
  added.forEach((badge, index) => {
    checkAddedBadge(badge, `${path}.added[${index}]`);
    const { id } = badge as AddedBadge;
    if (ids.has(id)) fail(`${path}.added[${index}].id`, 'different from the others');
    ids.add(id);
  });
  const counted = Object.hasOwn(fields, 'unlisted');
  const { max } = PLAYER_LIST_LIMITS.count;
  if (counted) integer(fields.unlisted, `${path}.unlisted`, 1, max);
  if (removed.length === 0 && added.length === 0 && !counted) {
    fail(path, 'left out when it changes nothing');
  }
}

/**
 * Throws `Invalid` at the first month of `value` that is not a month with a count, and when there
 * is none (an empty set is not stored).
 */
export function checkPlayerMonthly(value: unknown, path: string): void {
  const months = record(
    value,
    path,
    PLAYER_LIST_LIMITS.months,
    MONTH_KEY,
    'months written YYYY-MM',
  );
  const { min, max } = PLAYER_LIST_LIMITS.count;
  for (const [month, count] of Object.entries(months)) integer(count, `${path}.${month}`, min, max);
  if (Object.keys(months).length === 0) fail(path, 'left out when it has no month');
}

/**
 * The description of a badge made from the picture file `fileName`: the name without its
 * extension, cut to the limit (never in the middle of a character).
 */
export function badgeLabelOf(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  const base = dot > 0 ? fileName.slice(0, dot) : fileName;
  let label = '';
  for (const character of base) {
    if (label.length + character.length > PLAYER_LIST_LIMITS.badgeLabel) break;
    label += character;
  }
  return label.replaceAll('\0', '').trim();
}

/** The files the badges added name. */
export function badgePictures(badges: Readonly<PlayerBadges> | undefined): AssetRef[] {
  return badges === undefined ? [] : badges.added.map((badge) => badge.picture);
}

/** What a badge of the website is, for the lists a clip shows. */
export interface ShownBadge {
  /** The website's picture address, or the badge's id when it is the user's own. */
  readonly key: string;
  /** Whether it is the user's own (its picture is a library file). */
  readonly own: AssetRef | null;
  readonly description: string;
}

/**
 * The badges a clip shows: the website's (`website`, in its order) without those left off, then
 * the added ones. `total` is how many badges the player has in all (the website's count, which
 * may be more than it lists), less the listed ones that are left off, plus the added ones and
 * those only counted.
 */
export function shownBadges(
  badges: Readonly<PlayerBadges> | undefined,
  website: readonly { readonly imageUrl: string; readonly description: string }[],
  websiteTotal: number,
): { list: ShownBadge[]; total: number } {
  const shown: ShownBadge[] = website
    .filter((badge) => badges === undefined || !badges.removed.includes(badge.imageUrl))
    .map((badge) => ({ key: badge.imageUrl, own: null, description: badge.description }));
  const left = website.length - shown.length;
  for (const badge of badges?.added ?? []) {
    shown.push({ key: badge.id, own: badge.picture, description: badge.label });
  }
  return {
    list: shown,
    total: Math.max(0, websiteTotal - left) + (badges?.added.length ?? 0) + (badges?.unlisted ?? 0),
  };
}

/** One month of the plays per month. */
export interface MonthCount {
  readonly month: string;
  readonly count: number;
}

/**
 * The plays per month a clip shows: the website's months (oldest first) with the counts typed for
 * them, and the months typed that the website has not (put in their place by date).
 */
export function shownMonthly(
  monthly: Readonly<PlayerMonthly> | undefined,
  website: readonly MonthCount[],
): MonthCount[] {
  if (monthly === undefined) return [...website];
  const typed = new Map(Object.entries(monthly));
  const months = website.map((entry): MonthCount => ({
    month: entry.month,
    count: typed.get(entry.month) ?? entry.count,
  }));
  const known = new Set(website.map((entry) => entry.month));
  for (const [month, count] of typed) if (!known.has(month)) months.push({ month, count });
  return months.sort((a, b) => (a.month < b.month ? -1 : a.month > b.month ? 1 : 0));
}
