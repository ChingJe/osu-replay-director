/**
 * The views of the cards an export's time line shows (`createCardViews`), made from the job's
 * card clips the way the studio's preview makes them.
 */

import { cardChangesOf } from '@ord/core';
import { cardClipsOf, cardLookKey, shapeOf } from '@ord/core/edit';
import { viewOfCard } from '../scenes/card-source.ts';
import type { CardToDraw } from '../scenes/card-source.ts';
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
  const looks = new Map<string, CardToDraw>();
  const shape = shapeOf(job.timeline);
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
      own: cardChangesOf(card),
      shape,
    });
  }
  try {
    for (const [key, card] of looks) {
      const view = await viewOfCard(scenes, card);
      view.layout({ width: job.video.width, height: job.video.height });
      views.set(key, view);
    }
  } catch (error) {
    for (const view of views.values()) view.destroy();
    throw error;
  }
  return views;
}
