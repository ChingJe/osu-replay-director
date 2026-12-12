/**
 * Which of the website's pictures a play's scenes show: the player's cover and badges and the
 * covers of the best scores in view. The application downloads these (`osuApi.pictures`) and
 * puts the pictures it has into the scene data (`SceneData.pictures`); asking only for those in
 * view keeps a play from downloading the covers of a hundred best scores.
 */

import { MAX_BADGE_LIST } from '../api-osu.ts';
import type { OsuScore, OsuUser } from '../api-osu.ts';
import { STYLE_PACK_LIMITS } from '../styles/style-pack-limits.ts';
import { TOP_PLAYS_PICTURE_ROWS, topPlayWindow } from './scene-charts.ts';

/** What the pictures a scene shows are worked out from. */
export interface ScenePictureSource {
  /** The player's profile; null without the API. */
  user: OsuUser | null;
  /** The player's best scores, best first, without this play. */
  topPlays: readonly OsuScore[];
  /** The place this play takes among them, from 0; null when it takes none. */
  topPlayIndex: number | null;
}

/**
 * The place a best score has in the list a scene shows, which has this play among them: its
 * own, one lower for every score from this play's place down.
 */
export function topPlayRank(at: number, topPlayIndex: number | null): number {
  return at + (topPlayIndex !== null && at >= topPlayIndex ? 1 : 0);
}

/**
 * Whether the best score at `at` has its cover shown with this play at `topPlayIndex`, among
 * `scores` best scores: it is one of the rows from the first in view on.
 */
export function topPlayHasCover(at: number, topPlayIndex: number | null, scores: number): boolean {
  const length = scores + (topPlayIndex === null ? 0 : 1);
  const first = topPlayWindow(topPlayIndex, length);
  const place = topPlayRank(at, topPlayIndex);
  return place >= first && place < first + TOP_PLAYS_PICTURE_ROWS;
}

/**
 * The addresses of the pictures to download for a play's scenes, each once: the player's cover,
 * their first {@link MAX_BADGE_LIST} badges, and the covers of the best scores that have one
 * shown (`topPlayHasCover`). At most 1 + 8 + 9.
 */
export function scenePictureUrls(source: ScenePictureSource): string[] {
  const urls = new Set<string>();
  const { user } = source;
  if (user?.coverUrl != null) urls.add(user.coverUrl);
  for (const badge of user?.badgeList.slice(0, MAX_BADGE_LIST) ?? []) urls.add(badge.imageUrl);
  const scores = source.topPlays.slice(0, STYLE_PACK_LIMITS.sceneTopPlays - 1);
  scores.forEach((score, at) => {
    const cover = score.beatmap?.coverUrl;
    if (cover != null && topPlayHasCover(at, source.topPlayIndex, scores.length)) urls.add(cover);
  });
  return [...urls];
}

/**
 * The addresses of the covers a card draws of the scores it lists: those of the rows in view
 * around this play's place in its list (the rows' own count, as the card's list is cut). Rows
 * the user added have none, and a row with a picture typed for its cover draws that one.
 */
export function topPlayCoverUrls(shown: {
  readonly rows: readonly { readonly coverUrl: string | null; readonly cover?: unknown }[];
  readonly index: number | null;
}): string[] {
  const rows = shown.rows.slice(0, STYLE_PACK_LIMITS.sceneTopPlays - 1);
  const first = topPlayWindow(shown.index, rows.length + (shown.index === null ? 0 : 1));
  const urls = new Set<string>();
  rows.forEach((row, at) => {
    const place = topPlayRank(at, shown.index);
    const website = row.cover === undefined ? row.coverUrl : null;
    if (website !== null && place >= first && place < first + TOP_PLAYS_PICTURE_ROWS) {
      urls.add(website);
    }
  });
  return [...urls];
}
