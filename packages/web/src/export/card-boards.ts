/**
 * The boards of the website a card of an export job needs and the job does not keep. A job keeps
 * the boards of the cards that draw the play's place only (what is left out is left out for a
 * card that draws none), and its check cannot tell which those are (it has no play to draw the
 * cards with); the export, which has the play, can.
 */

import { cardPlaceJudge } from '../scenes/card-places.ts';
import {
  exportBoardId,
  keptBoardId,
  needsLocalRows,
  jobBoardQueries,
  websiteQueries,
} from '@ord/core';
import type {
  BoardQuery,
  ExportLocal,
  ExportOnline,
  FrameShape,
  SceneData,
  StyleRegistry,
} from '@ord/core';
import type { EditTimeline } from '@ord/core/edit';

/**
 * The boards a card of `timeline` that draws its place on the play `data` needs, which `online`
 * does not keep: the card is drawn without its place. None when the website told nothing of the
 * play (the job has no board to rank it among).
 */
export function missingCardBoards(
  timeline: Readonly<Pick<EditTimeline, 'video'>>,
  shape: FrameShape,
  online: Readonly<Pick<ExportOnline, 'beatmap' | 'boards'>>,
  data: SceneData,
  styles: StyleRegistry,
): BoardQuery[] {
  if (online.beatmap === null) return [];
  const kept = new Set(online.boards.map(keptBoardId));
  return websiteQueries(jobBoardQueries(timeline, shape, styles, cardPlaceJudge(data))).filter(
    (query) => !kept.has(exportBoardId(query)),
  );
}

/**
 * Whether a card of `timeline` that draws its place on the play `data` lists the library's
 * replays and the job (`local`) keeps none: the card is drawn without those rows.
 */
export function lacksCardRows(
  timeline: Readonly<Pick<EditTimeline, 'video'>>,
  shape: FrameShape,
  local: Readonly<ExportLocal> | null | undefined,
  data: SceneData,
  styles: StyleRegistry,
): boolean {
  return (
    (local === undefined || local === null) &&
    needsLocalRows(jobBoardQueries(timeline, shape, styles, cardPlaceJudge(data)))
  );
}
