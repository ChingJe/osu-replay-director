/**
 * Files a video's look uses (the pictures and videos of elements the user adds, and the sound files of its sound clips), referred to by
 * the SHA-256 of their content: the library keeps each file once under its hash, and a style
 * layout preset packs the files it refers to.
 */

import { fail, integer, list, object, oneOf, pattern, text } from './field-checks.ts';
import { isWebsitePictureUrl } from './osu-api/picture-url.ts';

export const ASSET_TYPES = [
  'png',
  'jpeg',
  'webp',
  'gif',
  'mp4',
  'webm',
  'mov',
  'mkv',
  'm4a',
  'mp3',
  'ogg',
  'wav',
  'flac',
] as const;
export type AssetType = (typeof ASSET_TYPES)[number];

/** The SHA-256 of a file in lower-case hex. */
export const SHA256_HEX = /^[0-9a-f]{64}$/;
/**
 * The key of a file the library does not hold: `link-` and 32 hex digits, made when the file is
 * linked (not from its content, so that it stays when the file is relinked or changed).
 */
export const LINK_KEY = /^link-[0-9a-f]{32}$/;
/** What names a file of the library: the SHA-256 of a copy, or the key of a linked file. */
export const ASSET_KEY = /^(?:[0-9a-f]{64}|link-[0-9a-f]{32})$/;

/** The keys written in `text` (JSON, a settings file), in any shape: what refers to files is traced without knowing the shape of what refers to them. */
export function assetKeysIn(text: string): string[] {
  return text.match(/link-[0-9a-f]{32}|[0-9a-f]{64}/g) ?? [];
}

/** Whether `key` names a linked file (the library holds no copy of it, only a registration). */
export function isLinkKey(key: string): boolean {
  return LINK_KEY.test(key);
}
/** Most files one look refers to. */
export const MAX_ASSETS = 100;

export interface AssetRef {
  /**
   * What names the file: the SHA-256 of its content for a file the library holds, or the
   * `link-…` key of a file it only points to (see {@link ASSET_KEY}). The name of the field is
   * the first of these, which every file made before links has.
   */
  sha256: string;
  type: AssetType;
  /** The file's name when it was added, only for showing (at most 255 characters). */
  name: string;
}

/**
 * A player's profile picture as the application keeps it (downloaded from the osu! website by
 * `osuApi.pictures`): by the player's id on the website and the SHA-256 of the picture.
 */
export interface AvatarRef {
  userId: number;
  sha256: string;
}

/** Most profile pictures one play shows: its leaderboard's 50 players, its own, and room to spare. */
export const MAX_AVATARS = 101;

/**
 * A picture of the website other than a player's profile picture (a profile cover, a badge, the
 * card cover of a beatmap), as the application keeps it: by the address it came from and the
 * SHA-256 of the picture.
 */
export interface PictureRef {
  /** An address `isWebsitePictureUrl` accepts. */
  url: string;
  sha256: string;
}

/**
 * Most pictures one `osuApi.pictures` request asks for, and most a play shows: its profile
 * pictures (up to {@link MAX_AVATARS}), the player's cover (1), badges (8) and the covers of the
 * best scores in view (9), with room to spare.
 */
export const MAX_PICTURES = 120;

/** Throws `Invalid` at the first entry of `value` that is not an `AvatarRef`, or a player listed twice. */
export function checkAvatarRefs(value: unknown, path: string): void {
  const avatars = list(value, path, MAX_AVATARS);
  const players = new Set<number>();
  for (const [index, avatar] of avatars.entries()) {
    const at = `${path}[${index}]`;
    const fields = object(avatar, at, ['userId', 'sha256']);
    const userId = integer(fields.userId, `${at}.userId`, 1, Number.MAX_SAFE_INTEGER);
    if (players.has(userId)) fail(`${at}.userId`, 'a player not listed before');
    players.add(userId);
    pattern(fields.sha256, `${at}.sha256`, SHA256_HEX, 'a SHA-256 in lower-case hex');
  }
}

/** Throws `Invalid` at the first entry of `value` that is not a `PictureRef`, or an address listed twice. */
export function checkPictureRefs(value: unknown, path: string): void {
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

/** Throws `Invalid` at the first entry of `value` that is not an `AssetRef`, or a hash listed twice. */
export function checkAssetRefs(value: unknown, path: string): void {
  const assets = list(value, path, MAX_ASSETS);
  const hashes = new Set<string>();
  for (const [index, asset] of assets.entries()) {
    const at = `${path}[${index}]`;
    const fields = object(asset, at, ['sha256', 'type', 'name']);
    const hash = pattern(fields.sha256, `${at}.sha256`, ASSET_KEY, 'a SHA-256 or link key');
    if (hashes.has(hash)) fail(`${at}.sha256`, 'a file not listed before');
    hashes.add(hash);
    oneOf(fields.type, `${at}.type`, ASSET_TYPES);
    text(fields.name, `${at}.name`, 255);
  }
}
