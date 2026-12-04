/**
 * Which boards of the website the clips of an export job ask for, for the job's maker (which loads
 * those) and its check (which requires them).
 */

import { boardQueriesOf } from '../edit/stored-options.ts';
import type { BoardOwner } from '../edit/stored-options.ts';
import type { EditTimeline } from '../edit/edit-timeline.ts';
import type { StyleRegistry } from '../styles/registry.ts';

import { usesLocal, usesWebsite } from '../widgets/board-query.ts';
import type { BoardQuery } from '../widgets/board-query.ts';
import { effectiveModsFilter } from '../widgets/leaderboard-filter.ts';

/** The clips of `timeline` that are drawn (enabled, on a track that is on) and have a look, as board owners. */
export function drawnBoardOwners(timeline: Readonly<Pick<EditTimeline, 'video'>>): BoardOwner[] {
  return timeline.video.flatMap((track) =>
    track.disabled
      ? []
      : track.clips.flatMap((clip): BoardOwner[] => {
          if (clip.disabled) return [];
          if (clip.kind === 'element') {
            return [{ type: clip.type, styleId: clip.styleId, options: clip.options }];
          }
          if (clip.kind === 'scene') {
            return [{ type: clip.scene, styleId: clip.styleId, options: clip.options }];
          }
          return [];
        }),
  );
}

/** The boards the drawn clips of `timeline` ask for, each once. */
export function timelineBoardQueries(
  timeline: Readonly<Pick<EditTimeline, 'video'>>,
  styles: StyleRegistry,
): BoardQuery[] {
  return boardQueriesOf(styles, drawnBoardOwners(timeline));
}

/** The boards among `queries` that list scores of the website (a job keeps those of it). */
export function websiteQueries(queries: readonly Readonly<BoardQuery>[]): BoardQuery[] {
  return queries.filter(usesWebsite);
}

/** Whether a board among `queries` lists the library's replays (a job then keeps them). */
export function needsLocalRows(queries: readonly Readonly<BoardQuery>[]): boolean {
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

/** `exportBoardKey` as one text. */
export function exportBoardId(query: Readonly<BoardQuery>): string {
  const { filter, order } = exportBoardKey(query);
  return `${filter}|${String(order)}`;
}
