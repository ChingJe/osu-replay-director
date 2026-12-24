/** What a panel says of its clips under their name: what they lack, that a play has no mods. */

import { boardQueryOf, scoresFromOf, sourcedQuery } from '@ord/core';
import type { VideoClip } from '@ord/core/edit';
import type { SectionNeeds } from '../../project/website-hint.ts';
import {
  beatmapNeeds,
  boardNeeds,
  drawsBoard,
  NO_NEEDS,
  ownerOf,
  playerNeeds,
} from '../../project/website-needs.ts';
import type { StyledClip } from '../../project/website-needs.ts';
import { currentStyles } from '../../render/pack/installed-packs.ts';
import { hintLine } from '../../ui/hint-line.ts';
import type { PanelContext } from './context.ts';
import { dataOffTip } from './place-use.ts';

type HintsContext = Pick<
  PanelContext,
  'sceneData' | 'unsetScoresFrom' | 'websiteLine' | 'drawnMods'
>;

/** What `clips` draw of the osu! website, by the section of the panel its values are in. */
export function clipWebsiteNeeds(
  clips: readonly StyledClip[],
  { sceneData, unsetScoresFrom }: Pick<HintsContext, 'sceneData' | 'unsetScoresFrom'>,
): SectionNeeds[] {
  const styles = currentStyles();
  const queries = clips
    .filter((clip) => drawsBoard(styles, clip) && dataOffTip([clip], sceneData) === null)
    .map((clip) => ({
      leaderboard: clip.kind === 'element' && clip.type === 'leaderboard',
      query: sourcedQuery(boardQueryOf(styles, ownerOf(clip)), unsetScoresFrom),
    }));
  const local = queries.some(
    ({ leaderboard, query }) => leaderboard && scoresFromOf(query) === 'local',
  );
  const needs: SectionNeeds[] = [
    { section: 'board', needs: boardNeeds(queries.map(({ query }) => query)) },
    { section: 'player', needs: playerNeeds(styles, clips) },
    {
      section: 'beatmap',
      needs: beatmapNeeds(
        styles,
        clips.filter((clip) => clip.kind === 'scene'),
      ),
    },
  ];
  return local ? [{ section: 'localBoard', needs: NO_NEEDS }, ...needs] : needs;
}

export function clipHints(
  ctx: HintsContext,
  clips: readonly { readonly kind: string }[],
): HTMLElement[] {
  const styled = (clips as readonly VideoClip[]).filter(
    (clip): clip is StyledClip => clip.kind === 'element' || clip.kind === 'scene',
  );
  if (styled.length === 0) return [];
  const line = ctx.websiteLine('clips', () => clipWebsiteNeeds(styled, ctx));
  const mods =
    styled.length === clips.length &&
    styled.every((clip) => clip.kind === 'element' && clip.type === 'mods');
  return [
    ...(line === null ? [] : [line]),
    ...(mods && ctx.drawnMods.length === 0
      ? [
          hintLine(
            'no-mods',
            'This play has no mods',
            'This play has no mods, so nothing is drawn.',
          ),
        ]
      : []),
  ];
}
