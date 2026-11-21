/**
 * The website's pictures a play's scenes show besides players' profile pictures (the player's
 * cover and badges, the covers of their best scores in view), downloaded through
 * `osuApi.pictures`: no API request, a few at a time, kept by the SHA-256 of their bytes.
 */

import { MAX_PICTURES_PER_REQUEST, scenePictureUrls } from '@ord/core';
import type { OsuScore, OsuUser, PictureRef, SceneData } from '@ord/core';
import type { Ask } from './online-play.ts';

/**
 * The pictures at `urls` the website has and the main process could keep, in the order asked;
 * none for the others, and none at all when they cannot be had. At most
 * {@link MAX_PICTURES_PER_REQUEST} addresses are asked for.
 */
export async function loadPictures(ask: Ask, urls: readonly string[]): Promise<PictureRef[]> {
  const wanted = urls.slice(0, MAX_PICTURES_PER_REQUEST);
  if (wanted.length === 0) return [];
  const hashes = await ask('osuApi.pictures', { urls: wanted });
  if (hashes === null) return [];
  return wanted.flatMap((url, index) => {
    const sha256 = hashes[index];
    return typeof sha256 === 'string' ? [{ url, sha256 }] : [];
  });
}

/**
 * The pictures a play's scenes show: its player's cover and badges and the covers of the best
 * scores in view (`scenePictureUrls`), with this play at `topPlayIndex` among them.
 */
export function loadScenePictures(
  ask: Ask,
  player: OsuUser | null,
  topPlays: readonly OsuScore[],
  topPlayIndex: number | null,
): Promise<PictureRef[]> {
  return loadPictures(ask, scenePictureUrls({ user: player, topPlays, topPlayIndex }));
}

/** The pictures of `refs` as `SceneData.pictures` keeps them: by address. */
export function pictureMap(refs: readonly PictureRef[]): SceneData['pictures'] {
  return Object.fromEntries(refs.map((ref) => [ref.url, ref.sha256]));
}
