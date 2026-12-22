/**
 * The views of the cards an export's time line shows (`createCardViews`), made from the job's
 * card clips the way the studio's preview makes them.
 */

import { boardQueryOf, sceneDataForCard } from '@ord/core';
import type { CardChanges, SceneChoice, SceneKind } from '@ord/core';
import { cardClipsOf, cardLookKey } from '@ord/core/edit';
import { currentStyles } from '../render/pack/installed-packs.ts';
import { createSceneView } from '../scenes/create-scene-view.ts';
import type { SceneView } from '../scenes/scene-view.ts';
import type { LoadedExport } from './export-load.ts';

/**
 * The cards the time line shows, one view for each look (`lookKey`) its card clips have, drawn in
 * the clip's style and options: cards of one look share a view.
 */
export async function createCardViews(loaded: LoadedExport): Promise<Map<string, SceneView>> {
  const views = new Map<string, SceneView>();
  const { scenes } = loaded;
  if (scenes === null) return views;
  const { job } = loaded;
  const looks = new Map<string, { kind: SceneKind; choice: SceneChoice; own: CardChanges }>();
  for (const card of cardClipsOf(job.timeline)) {
    looks.set(cardLookKey(card), {
      kind: card.scene,
      choice: {
        styleId: card.styleId,
        options: card.options,
        theme: card.theme,
        ...(card.skinId === undefined ? {} : { skinId: card.skinId }),
        ...(card.hiddenMods === undefined ? {} : { hiddenMods: card.hiddenMods }),
      },
      own: { player: card.player, topPlays: card.topPlays },
    });
  }
  try {
    for (const [key, { kind, choice, own }] of looks) {
      // The card shows its place on the board its own Data names, the player as its own values
      // say and the best scores it lists.
      const data = sceneDataForCard(
        scenes.dataFor(boardQueryOf(currentStyles(), { type: kind, ...choice })),
        own,
      );
      const view = await createSceneView(choice, data, {
        avatar: loaded.avatarUrl,
      });
      view.layout({ width: job.video.width, height: job.video.height });
      views.set(key, view);
    }
  } catch (error) {
    for (const view of views.values()) view.destroy();
    throw error;
  }
  return views;
}
