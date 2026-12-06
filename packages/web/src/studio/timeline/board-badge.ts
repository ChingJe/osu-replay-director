/**
 * The mark on a clip that shows the play's place on a leaderboard: the scores its own Data lists
 * and how it ranks them (`Global · PP`, `HDDT · Score`, `Local · Score`, `Global + local · PP`),
 * so that clips with different boards
 * can be told apart on the time line.
 */

import { boardQueryOf, modsFilterLabel, readsBoard, scoresFromOf } from '@ord/core';
import type { BoardOwner, CardPlaceJudge } from '@ord/core';
import type { AudioClip, VideoClip } from '@ord/core/edit';
import { el } from '../../dom.ts';
import { currentStyles } from '../../render/pack/installed-packs.ts';

/**
 * The text of the mark of `clip`; null for a clip that shows no place, a card `drawsPlace` says
 * draws none included.
 */
export function boardBadgeText(
  clip: Readonly<VideoClip | AudioClip>,
  replayMods: readonly string[] = [],
  drawsPlace?: CardPlaceJudge,
): string | null {
  if (clip.kind !== 'element' && clip.kind !== 'scene') return null;
  if (clip.kind === 'scene' && drawsPlace?.(clip) === false) return null;
  const owner: BoardOwner = {
    type: clip.kind === 'scene' ? clip.scene : clip.type,
    styleId: clip.styleId,
    options: clip.options,
  };
  const styles = currentStyles();
  if (!readsBoard(styles, owner)) return null;
  const query = boardQueryOf(styles, owner);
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
    from === 'website'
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
  drawsPlace?: CardPlaceJudge,
): HTMLElement | null {
  const text = boardBadgeText(clip, [], drawsPlace);
  return text === null ? null : el('span', { class: 'tl-clip__board', text });
}
