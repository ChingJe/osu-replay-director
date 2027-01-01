/**
 * What the scenes show of the osu! website besides what the widgets draw: the player's best scores
 * and the pictures. What cannot be had is null, and the scenes leave out what depends on it.
 */

import type { OsuBeatmap, OsuScore, OsuUser, PictureRef, WidgetSources } from '@ord/core';
import { call } from '../ipc.ts';
import { loadPictures, loadScenePictures } from '../playback/online-pictures.ts';
import type { Ask } from '../playback/online-play.ts';
import type { WidgetFeed } from '../playback/widget-sources.ts';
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
export function loadCoverRefs(
  urls: readonly string[],
  feed: Pick<WidgetFeed, 'noting'> | null,
): Promise<PictureRef[]> {
  return loadPictures(feed?.noting(ask) ?? ask, urls);
}

/**
 * The website's pictures a play's scenes show (the player's cover and badges, the covers of the
 * best scores in view, with this play at `topPlayIndex` among them), downloaded; none without a
 * profile, or when they cannot be had.
 */
export function loadScenePictureRefs(
  player: OsuUser | null,
  topPlays: readonly OsuScore[],
  topPlayIndex: number | null,
  feed: Pick<WidgetFeed, 'noting'> | null,
): Promise<PictureRef[]> {
  return player === null
    ? Promise.resolve([])
    : loadScenePictures(feed?.noting(ask) ?? ask, player, topPlays, topPlayIndex);
}

/**
 * The website's parts of a play's scenes: of the difficulty `md5` (null: the library does not list
 * it, and nothing is asked), and of the player `feed` knows, whose
 * best scores are asked for with `bestScores`.
 */
export async function loadSceneOnline(
  widgets: WidgetSources,
  feed: Pick<WidgetFeed, 'beatmapOf' | 'topPlays'> | null,
  md5: string | null,
  bestScores: boolean,
): Promise<SceneOnline> {
  const [onlineBeatmap, topPlays] =
    feed === null || md5 === null
      ? [null, null]
      : await Promise.all([feed.beatmapOf(md5), bestScores ? feed.topPlays() : null]);
  const avatar = avatarOf(widgets, widgets.player?.userId);
  return { onlineBeatmap, topPlays, avatarUrl: avatar === null ? null : pictureUrl(avatar) };
}
