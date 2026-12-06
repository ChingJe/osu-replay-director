/**
 * Which boards of the website a project asks for: the one of each clip that shows the play's
 * place, and the thumbnail's.
 */

import { boardQueriesOf, drawnBoardOwners } from '@ord/core';
import type { BoardQuery, CardPlaceJudge, StyleRegistry, ThumbnailDesign } from '@ord/core';
import type { EditTimeline } from '@ord/core/edit';
import { currentStyles } from '../render/pack/installed-packs.ts';

/**
 * The boards the video asks of the website now: that of each clip of the time line that shows the
 * play's place (each query once) and that of the thumbnail, when it is given. A card `drawsPlace`
 * says draws no place asks for none.
 */
export function projectBoardQueries(
  timeline: Readonly<Pick<EditTimeline, 'video'>>,
  thumbnail: Pick<ThumbnailDesign, 'styleId' | 'options'> | null = null,
  styles: StyleRegistry = currentStyles(),
  drawsPlace?: CardPlaceJudge,
): BoardQuery[] {
  // The leaderboards first: what a tool reads as "the" board of the video is theirs.
  const owners = drawnBoardOwners(timeline, drawsPlace).sort(
    (a, b) => Number(b.type === 'leaderboard') - Number(a.type === 'leaderboard'),
  );
  if (thumbnail !== null) {
    owners.push({ type: 'thumbnail', styleId: thumbnail.styleId, options: thumbnail.options });
  }
  return boardQueriesOf(styles, owners);
}
