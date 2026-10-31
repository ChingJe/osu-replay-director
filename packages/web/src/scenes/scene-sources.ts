/**
 * What the scenes show of the osu! website, loaded through the application's osu! API client
 * (which keeps its answers and limits how often it asks): the beatmap's page and the player's
 * best scores; and the player's avatar, which the widgets' sources already have. Without the API,
 * or for what the website does not know, each is null, and the scenes leave out what depends on
 * it.
 */

import { TOP_PLAYS_SIZE } from '@ord/core';
import type { OsuBeatmap, OsuScore, WidgetSources } from '@ord/core';
import { call } from '../ipc.ts';
import { avatarOf, avatarPictureUrl } from '../render/media/avatars.ts';

export interface SceneOnline {
  readonly onlineBeatmap: OsuBeatmap | null;
  readonly topPlays: readonly OsuScore[] | null;
  /** Where the player's avatar is (`ord://avatar/…`); null without one. */
  readonly avatarUrl: string | null;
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
    online ? call('osuApi.beatmap', { md5 }).catch(() => null) : Promise.resolve(null),
    online && userId !== undefined
      ? call('osuApi.userBest', { userId, limit: TOP_PLAYS_SIZE }).catch(() => null)
      : Promise.resolve(null),
  ]);
  const avatar = avatarOf(widgets, userId);
  return { onlineBeatmap, topPlays, avatarUrl: avatar === null ? null : avatarPictureUrl(avatar) };
}
