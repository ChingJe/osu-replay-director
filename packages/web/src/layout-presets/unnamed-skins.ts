/** The places of a look whose skin has no name that is known now, when the look is saved. Pure. */

import { SCENE_KINDS } from '@ord/core';
import type { LayoutPresetParts, SceneLooks } from '@ord/core';
import { cardLooksOf } from '@ord/core/edit';
import type { StudioProject } from '../project/project.ts';

/** Stands for the name of such a skin while the parts are made; no skin can have it. */
export const UNNAMED_SKIN = '\0';

interface Named {
  skinName?: string;
}

function name(place: Named, before: Readonly<Named> | undefined): void {
  if (place.skinName !== UNNAMED_SKIN) return;
  if (before?.skinName === undefined) delete place.skinName;
  else place.skinName = before.skinName;
}

/**
 * Gives each place of `parts` whose skin is {@link UNNAMED_SKIN} the name `saved` (the layout preset
 * the parts are saved over or compared with) has there, or none.
 */
export function nameSkinsAsSaved(
  parts: LayoutPresetParts,
  saved: Readonly<LayoutPresetParts> | null,
): void {
  if (parts.scenes !== undefined) {
    for (const kind of SCENE_KINDS) {
      const before = saved?.scenes?.[kind] ?? [];
      // The n-th card is the n-th look's, the last look's when there are more cards.
      for (const [n, look] of parts.scenes[kind].entries()) name(look, before[n] ?? before.at(-1));
    }
  }
  for (const track of parts.tracks?.video ?? []) {
    if ('role' in track) continue;
    const before = saved?.tracks?.video.find((each) => each.id === track.id);
    const clips = before === undefined || 'role' in before ? [] : before.clips;
    for (const [n, clip] of track.clips.entries()) {
      const was = clips.find(({ id }) => id === clip.id) ?? clips[n];
      name(clip, was?.type === clip.type ? was : undefined);
    }
  }
  if (parts.thumb !== undefined) name(parts.thumb, saved?.thumb);
  if (parts.skin === undefined) return;
  const skins = [
    [parts.skin, saved?.skin],
    [parts.skin.others?.[0], saved?.skin?.others?.[0]],
  ] as const;
  for (const [skin, before] of skins) {
    if (skin?.name !== UNNAMED_SKIN) continue;
    if (before === undefined) {
      delete parts.skin;
      return;
    }
    skin.name = before.name;
  }
}

/**
 * `scenes`, the cards' looks as they were just saved from `project`, with the skins of `project`
 * that `away` says cannot be read now: a name does not lead back to those.
 */
export function withAwaySceneSkins(
  scenes: Readonly<SceneLooks>,
  project: Pick<StudioProject, 'scenes' | 'timeline'>,
  away: (skinId: string) => boolean,
): SceneLooks {
  const own = cardLooksOf(project.timeline, project.scenes);
  return Object.fromEntries(
    SCENE_KINDS.map((kind) => [
      kind,
      scenes[kind].map((look, n) => {
        const { styleId, skinId } = own[kind][n] ?? {};
        return skinId !== undefined && styleId === look.styleId && away(skinId)
          ? { ...look, skinId }
          : look;
      }),
    ]),
  ) as unknown as SceneLooks;
}
