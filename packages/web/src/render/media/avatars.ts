/**
 * The players' profile pictures as the page reads them: downloaded by the main process from the
 * osu! website's image host (`osuApi.avatars`) and kept there by the SHA-256 of their bytes,
 * which is all the page knows of one (`WidgetSources.avatars` names each player's).
 */

import type { WidgetSources } from '@ord/core';

/** The address the page reads the picture `sha256` at. */
export function avatarPictureUrl(sha256: string): string {
  return `ord://avatar/${sha256}`;
}

/** What the window's media (`AssetMedia`) keys profile pictures by, before their hash. */
const AVATAR_KEY = 'avatar:';

/**
 * The key the window's media keeps the profile picture `sha256` under (`AssetMedia.use`), beside
 * the pictures of the asset folder, which it keeps under their bare hash.
 */
export function avatarPictureKey(sha256: string): string {
  return `${AVATAR_KEY}${sha256}`;
}

/** The address of the picture the window's media keeps under `key`. */
export function mediaPictureUrl(key: string): string {
  return key.startsWith(AVATAR_KEY)
    ? avatarPictureUrl(key.slice(AVATAR_KEY.length))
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
