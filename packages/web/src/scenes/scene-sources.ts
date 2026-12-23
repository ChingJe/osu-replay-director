/**
 * What the scenes show of the osu! website, loaded through the application's osu! API client
 * (which keeps its answers and limits how often it asks): the beatmap's page and the player's
 * best scores and their pictures; and the player's avatar, which the widgets' sources already have. Without the API,
 * or for what the website does not know, each is null, and the scenes leave out what depends on
 * it.
 */

import { TOP_PLAYS_SIZE } from '@ord/core';
import type { OsuBeatmap, OsuScore, OsuUser, PictureRef, WidgetSources } from '@ord/core';
import { call } from '../ipc.ts';
import { loadPictures, loadScenePictures } from '../playback/online-pictures.ts';
import type { Ask } from '../playback/online-play.ts';
import { avatarOf, pictureUrl } from '../render/media/pictures.ts';

export interface SceneOnline {
  readonly onlineBeatmap: OsuBeatmap | null;
  readonly topPlays: readonly OsuScore[] | null;
  /** Where the player's avatar is (`ord://picture/…`); null without one. */
  readonly avatarUrl: string | null;
}

/** Asks through the application's IPC; null for a call that fails. */
const ask: Ask = (channel, request) => call(channel, request).catch(() => null);

/**
 * The pictures at `urls` (the covers a card with best scores of its own shows besides those the
 * play's data has), downloaded as the others are: no API request.
 */
export function loadCoverRefs(urls: readonly string[]): Promise<PictureRef[]> {
  return loadPictures(ask, urls);
}

/**
 * The website's pictures a play's scenes show (the player's cover and badges, the covers of the
 * best scores in view, with this play at `topPlayIndex` among them), downloaded; none when the
 * API is not connected (`online` false), without a profile, or when they cannot be had.
 */
export function loadScenePictureRefs(
  player: OsuUser | null,
  topPlays: readonly OsuScore[],
  topPlayIndex: number | null,
  online: boolean,
): Promise<PictureRef[]> {
  return online && player !== null
    ? loadScenePictures(ask, player, topPlays, topPlayIndex)
    : Promise.resolve([]);
}

/**
 * The website's parts of a play's scenes: of the difficulty `md5`, and of the player the widgets'
 * sources know; nothing is asked for when `online` is false (the API is not connected).
 */
export async function loadSceneOnline(
  widgets: WidgetSources,
  md5: string,
  online: boolean,
): Promise<SceneOnline> {
  const userId = widgets.player?.userId;
  const [onlineBeatmap, topPlays] = await Promise.all([
    online
      ? ask('osuApi.beatmap', { md5 }).then((answer) => answer?.value ?? null)
      : Promise.resolve(null),
    online && userId !== undefined
      ? ask('osuApi.userBest', { userId, limit: TOP_PLAYS_SIZE }).then(
          (answer) => answer?.value ?? null,
        )
      : Promise.resolve(null),
  ]);
  const avatar = avatarOf(widgets, userId);
  return { onlineBeatmap, topPlays, avatarUrl: avatar === null ? null : pictureUrl(avatar) };
}
