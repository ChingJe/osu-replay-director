/**
 * Which boards of the website a project asks for: the one of each clip that shows the play's
 * place, and the thumbnail's, kept apart (see `BoardPool.setMatched`).
 */

import { boardQueriesOf, boardQueryKey, drawnBoardOwners, thumbnailOwnerOf } from '@ord/core';
import type {
  BoardOwner,
  BoardQuery,
  CardPlaceJudge,
  FrameShape,
  StyleRegistry,
  ThumbnailDesign,
} from '@ord/core';
import type { EditTimeline } from '@ord/core/edit';
import { currentStyles } from '../render/pack/installed-packs.ts';

/** The boards a project asks for, those of its clips apart from those of its thumbnail. */
export interface ProjectBoards {
  /** The boards of the clips that show the play's place, each once: an export job keeps these. */
  readonly clips: readonly Readonly<BoardQuery>[];
  /** The thumbnail's boards (none without a thumbnail); one may be a clip's as well. */
  readonly thumbnail: readonly Readonly<BoardQuery>[];
}

/** Every board `wanted` names, each once, the clips' first. */
export function everyBoard(wanted: ProjectBoards): BoardQuery[] {
  // As `boardQueriesOf` merges them: the first place of a board, its last query.
  const queries = new Map<string, BoardQuery>();
  for (const query of [...wanted.clips, ...wanted.thumbnail]) {
    queries.set(boardQueryKey(query), query);
  }
  return [...queries.values()];
}

/**
 * The boards the video asks of the website now: that of each clip of the time line that shows the
 * play's place (each query once) and that of the thumbnail, when it is given, kept apart. A card
 * `drawsPlace` says draws no place asks for none.
 */
export function projectBoards(
  timeline: Readonly<Pick<EditTimeline, 'video'>>,
  shape: FrameShape,
  thumbnail: Pick<ThumbnailDesign, 'styleId' | 'options'> | null = null,
  styles: StyleRegistry = currentStyles(),
  drawsPlace?: CardPlaceJudge,
): ProjectBoards {
  // The leaderboards first: what a tool reads as "the" board of the video is theirs.
  const owners = drawnBoardOwners(timeline, shape, drawsPlace).sort(
    (a, b) => Number(b.type === 'leaderboard') - Number(a.type === 'leaderboard'),
  );
  const thumbnailOwners: BoardOwner[] = thumbnail === null ? [] : [thumbnailOwnerOf(thumbnail)];
  return {
    clips: boardQueriesOf(styles, owners),
    thumbnail: boardQueriesOf(styles, thumbnailOwners),
  };
}

/** Every board of {@link projectBoards}, each once, the clips' first. */
export function projectBoardQueries(
  timeline: Readonly<Pick<EditTimeline, 'video'>>,
  shape: FrameShape,
  thumbnail: Pick<ThumbnailDesign, 'styleId' | 'options'> | null = null,
  styles: StyleRegistry = currentStyles(),
  drawsPlace?: CardPlaceJudge,
): BoardQuery[] {
  return everyBoard(projectBoards(timeline, shape, thumbnail, styles, drawsPlace));
}
