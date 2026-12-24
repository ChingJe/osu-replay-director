/**
 * Which boards of the website the clips of an export job ask for, for the job's maker (which loads
 * those) and its check (which requires them).
 */

import { boardQueriesOf } from '../scenes/stored-options.ts';
import type { BoardOwner } from '../scenes/stored-options.ts';
import { cardClipsOf } from '../edit/card-look.ts';
import type { EditTimeline, SceneClip } from '../edit/edit-timeline.ts';
import type { StyleRegistry } from '../styles/registry.ts';

import {
  BOARD_SCORES_FROM_KEY,
  WEBSITE_SCORES,
  chosenScoresFrom,
  sourcedQuery,
  usesLocal,
  usesWebsite,
} from '../widgets/board-query.ts';
import type { BoardQuery, SourcedQuery, UnsetScoresFrom } from '../widgets/board-query.ts';
import { effectiveModsFilter } from '../widgets/leaderboard-filter.ts';

/**
 * Whether a card draws the play's place, for the cards whose look is known to draw none to be
 * left out of the boards that are asked for: false only when it is known not to (what is not
 * known, such as the play's data not being there yet, is true).
 */
export type CardPlaceJudge = (card: Readonly<SceneClip>) => boolean;

/** The judgement that takes every card as not drawing a place: only the boards nothing else can do without. */
export const NO_CARD_PLACES: CardPlaceJudge = () => false;

/**
 * The clips of `timeline` that are drawn (enabled, on a track that is on) and have a look, as
 * board owners; a card `drawsPlace` says draws no place is left out.
 */
export function drawnBoardOwners(
  timeline: Readonly<Pick<EditTimeline, 'video'>>,
  drawsPlace?: CardPlaceJudge,
): BoardOwner[] {
  return timeline.video.flatMap((track) =>
    track.disabled
      ? []
      : track.clips.flatMap((clip): BoardOwner[] => {
          if (clip.disabled) return [];
          if (clip.kind === 'element') {
            return [{ type: clip.type, styleId: clip.styleId, options: clip.options }];
          }
          if (clip.kind === 'scene') {
            if (drawsPlace?.(clip) === false) return [];
            return [{ type: clip.scene, styleId: clip.styleId, options: clip.options }];
          }
          return [];
        }),
  );
}

/** The ids of the card clips of `timeline` that `drawsPlace` says draw the play's place (what a job records as `placeCards`). */
export function placeCardIds(
  timeline: Readonly<Pick<EditTimeline, 'video'>>,
  drawsPlace: CardPlaceJudge,
): string[] {
  return cardClipsOf(timeline)
    .filter((card) => drawsPlace(card))
    .map((card) => card.id);
}

/** The boards the drawn clips of `timeline` ask for, each once (those of the cards `drawsPlace` leaves out excepted). */
export function timelineBoardQueries(
  timeline: Readonly<Pick<EditTimeline, 'video'>>,
  styles: StyleRegistry,
  drawsPlace?: CardPlaceJudge,
): BoardQuery[] {
  return boardQueriesOf(styles, drawnBoardOwners(timeline, drawsPlace));
}

/** {@link timelineBoardQueries} of a job, whose leaderboards all name their source. */
export function jobBoardQueries(
  timeline: Readonly<Pick<EditTimeline, 'video'>>,
  styles: StyleRegistry,
  drawsPlace?: CardPlaceJudge,
): Readonly<SourcedQuery>[] {
  return timelineBoardQueries(timeline, styles, drawsPlace).map((query) =>
    sourcedQuery(query, WEBSITE_SCORES),
  );
}

/** `timeline` whose leaderboards all name their source: `unset` where nobody chose one. */
export function withScoresFrom(
  timeline: Readonly<EditTimeline>,
  unset: UnsetScoresFrom,
): EditTimeline {
  return {
    ...timeline,
    video: timeline.video.map((track) => ({
      ...track,
      clips: track.clips.map((clip) =>
        clip.kind === 'element' &&
        clip.type === 'leaderboard' &&
        chosenScoresFrom(clip.options) === null
          ? { ...clip, options: { ...clip.options, [BOARD_SCORES_FROM_KEY]: unset } }
          : clip,
      ),
    })),
  };
}

/** The boards among `queries` that list scores of the website (a job keeps those of it). */
export function websiteQueries<Q extends Readonly<SourcedQuery>>(queries: readonly Q[]): Q[] {
  return queries.filter(usesWebsite);
}

/** Whether a board among `queries` lists the library's replays (a job then keeps them). */
export function needsLocalRows(queries: readonly Readonly<SourcedQuery>[]): boolean {
  return queries.some(usesLocal);
}

/**
 * What names the board of `query` in a job (`ExportBoard`): the filter as the JSON of what decides
 * the scores it lists, and the order the scores were merged by (null for the global board, which
 * has the same scores in either).
 */
export function exportBoardKey(query: Readonly<BoardQuery>): {
  filter: string;
  order: string | null;
} {
  const filter = effectiveModsFilter(query.mods);
  return {
    filter: JSON.stringify(filter),
    order: filter.mode === 'global' ? null : query.order,
  };
}

/** What names a board a job keeps (`ExportBoard`) as one text: the same as {@link exportBoardId} of the query it answers. */
export function keptBoardId(board: Readonly<{ filter: string; order: string | null }>): string {
  return `${board.filter}|${String(board.order)}`;
}

/** `exportBoardKey` as one text. */
export function exportBoardId(query: Readonly<BoardQuery>): string {
  return keptBoardId(exportBoardKey(query));
}
