/**
 * The mark on a clip that shows the play's place on a leaderboard: the scores its own Data lists
 * and how it ranks them (`Global · PP`, `HDDT · Score`, `Local · Score`, `Global + local · PP`),
 * so that clips with different boards
 * can be told apart on the time line.
 */

import {
  WEBSITE_SCORES,
  boardQueryOf,
  modsFilterLabel,
  readsBoard,
  scoresFromOf,
  sourcedQuery,
} from '@ord/core';
import type { CardPlaceJudge, FrameShape, UnsetScoresFrom } from '@ord/core';
import { styledOwnerOf } from '@ord/core/edit';
import type { AudioClip, VideoClip } from '@ord/core/edit';
import { el } from '../../dom.ts';
import { currentStyles } from '../../render/pack/installed-packs.ts';

/**
 * The text of the mark of `clip`; null for a clip that shows no place, a card `drawsPlace` says
 * draws none included. `unset` is what a leaderboard nobody chose a source for lists.
 */
export function boardBadgeText(
  clip: Readonly<VideoClip | AudioClip>,
  shape: FrameShape,
  replayMods: readonly string[] = [],
  drawsPlace?: CardPlaceJudge,
  unset: UnsetScoresFrom = WEBSITE_SCORES,
): string | null {
  if (clip.kind !== 'element' && clip.kind !== 'scene') return null;
  if (clip.kind === 'scene' && drawsPlace?.(clip, shape) === false) return null;
  const owner = styledOwnerOf(clip, shape);
  const styles = currentStyles();
  if (!readsBoard(styles, owner)) return null;
  const query = sourcedQuery(boardQueryOf(styles, owner), unset);
  const { mode } = query.mods;
  const scores =
    mode === 'global'
      ? 'Global'
      : mode === 'replay'
        ? 'Replay mods'
        : modsFilterLabel(query.mods, replayMods).replaceAll(', ', '+') || 'Custom';
  const from = scoresFromOf(query);
  // The website's scores are the default and need no mark; a board of the library's replays says
  // so.
  const shown =
    from === WEBSITE_SCORES
      ? scores
      : from === 'local'
        ? scores === 'Global'
          ? 'Local'
          : `${scores} local`
        : `${scores} + local`;
  return `${shown} · ${query.order === 'pp' ? 'PP' : 'Score'}`;
}

/** The mark itself, or null. */
export function boardBadge(
  clip: Readonly<VideoClip | AudioClip>,
  shape: FrameShape,
  drawsPlace?: CardPlaceJudge,
  unset?: UnsetScoresFrom,
): HTMLElement | null {
  const text = boardBadgeText(clip, shape, [], drawsPlace, unset);
  return text === null ? null : el('span', { class: 'tl-clip__board', text });
}
