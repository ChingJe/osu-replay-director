/** What a panel says of its clips under their name: what they lack, that a play has no mods. */

import { boardQueryOf, sourcedQuery } from '@ord/core';
import type { FrameShape } from '@ord/core';
import { clipOfPlay, playField, playsRead, shapeOf, styledOwnerOf } from '@ord/core/edit';
import type { VideoClip } from '@ord/core/edit';
import type { SectionNeeds } from '../../project/website-hint.ts';
import {
  beatmapNeeds,
  boardNeeds,
  drawsBoard,
  NO_NEEDS,
  playerNeeds,
} from '../../project/website-needs.ts';
import type { StyledClip } from '../../project/website-needs.ts';
import { currentStyles } from '../../render/pack/installed-packs.ts';
import { hintLine } from '../../ui/hint-line.ts';
import type { PanelContext } from './context.ts';
import { dataOffTip } from './place-use.ts';

type HintsContext = Pick<
  PanelContext,
  'sceneData' | 'unsetScoresFrom' | 'websiteLine' | 'drawnMods' | 'state'
>;

/** What `clips` draw of the osu! website, by the section of the panel its values are in and the play. */
export function clipWebsiteNeeds(
  clips: readonly StyledClip[],
  shape: FrameShape,
  { sceneData, unsetScoresFrom }: Pick<HintsContext, 'sceneData' | 'unsetScoresFrom'>,
): SectionNeeds[] {
  const styles = currentStyles();
  const queriesOf = (own: readonly StyledClip[]) =>
    own
      .filter(
        (clip) => drawsBoard(styles, clip, shape) && dataOffTip([clip], sceneData, shape) === null,
      )
      .map((clip) => boardQueryOf(styles, styledOwnerOf(clip, shape)));
  // Local replays the user chose stay once the API is set up: there is nothing to say of them.
  const local =
    unsetScoresFrom === 'local' &&
    queriesOf(clips).some(({ scoresFrom }) => scoresFrom === 'unset');
  const needs = [...new Set(clips.flatMap(playsRead))].flatMap((play): SectionNeeds[] => {
    const own = clips.flatMap((clip) => (clipOfPlay(clip, play) as StyledClip | null) ?? []);
    return [
      {
        section: 'board',
        ...playField(play),
        needs: boardNeeds(queriesOf(own).map((query) => sourcedQuery(query, unsetScoresFrom))),
      },
      { section: 'player', ...playField(play), needs: playerNeeds(styles, own, shape) },
      {
        section: 'beatmap',
        ...playField(play),
        needs: beatmapNeeds(
          styles,
          own.filter((clip) => clip.kind === 'scene'),
          shape,
        ),
      },
    ];
  });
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
  const line = ctx.websiteLine('clips', () =>
    clipWebsiteNeeds(styled, shapeOf(ctx.state.timeline), ctx),
  );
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
