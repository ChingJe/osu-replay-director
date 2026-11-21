/**
 * The osu! website's pictures as the page reads them (profile pictures, covers, badges):
 * downloaded by the main process from the website's image hosts (`osuApi.pictures`) and kept
 * there by the SHA-256 of their bytes, which is all the page knows of one
 * (`WidgetSources.avatars` names each player's profile picture).
 */

import type { WidgetSources } from '@ord/core';

/** The address the page reads the picture `sha256` at. */
export function pictureUrl(sha256: string): string {
  return `ord://picture/${sha256}`;
}

/** What the window's media (`AssetMedia`) keys the website's pictures by, before their hash. */
const PICTURE_KEY = 'picture:';

/**
 * The key the window's media keeps the website's picture `sha256` under (`AssetMedia.use`), beside
 * the pictures of the asset folder, which it keeps under their bare hash.
 */
export function pictureKey(sha256: string): string {
  return `${PICTURE_KEY}${sha256}`;
}

/** The address of the picture the window's media keeps under `key`. */
export function mediaPictureUrl(key: string): string {
  return key.startsWith(PICTURE_KEY)
    ? pictureUrl(key.slice(PICTURE_KEY.length))
    : `ord://asset/${key}`;
}

/** The SHA-256 of the profile picture of `userId` in `sources`; null when it has none. */
export function avatarOf(
  sources: Readonly<WidgetSources> | null | undefined,
  userId: number | null | undefined,
): string | null {
  if (sources == null || userId == null) return null;
  return sources.avatars.find((avatar) => avatar.userId === userId)?.sha256 ?? null;
}
