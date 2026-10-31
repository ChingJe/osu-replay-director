/**
 * What the scenes show of the osu! website, loaded through the application's osu! API client
 * (which keeps its answers and limits how often it asks): the beatmap's page, the player's best
 * scores and the player's avatar. Without the API, or for what the website does not know, each is
 * null, and the scenes leave out what depends on it.
 */

import type { OsuBeatmap, OsuScore, WidgetSources } from '@ord/core';
import { call } from '../ipc.ts';
import { avatarPictureUrl } from '../render/media/avatars.ts';

export interface SceneOnline {
  readonly onlineBeatmap: OsuBeatmap | null;
  readonly topPlays: readonly OsuScore[] | null;
  /** Where the player's avatar is (`ord://avatar/…`); null without one. */
  readonly avatarUrl: string | null;
}

/** Where the player's avatar is, when the API is connected and knows the player and a picture. */
async function loadAvatar(widgets: WidgetSources): Promise<string | null> {
  const url = widgets.player?.avatarUrl ?? null;
  if (url === null) return null;
  try {
    const [sha256 = null] = await call('osuApi.avatars', { urls: [url] });
    return sha256 === null ? null : avatarPictureUrl(sha256);
  } catch {
    return null;
  }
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
  const [onlineBeatmap, topPlays, avatarUrl] = await Promise.all([
    online ? call('osuApi.beatmap', { md5 }).catch(() => null) : Promise.resolve(null),
    online && userId !== undefined
      ? call('osuApi.userBest', { userId, limit: 100 }).catch(() => null)
      : Promise.resolve(null),
    loadAvatar(widgets),
  ]);
  return { onlineBeatmap, topPlays, avatarUrl };
}
