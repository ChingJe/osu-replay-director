/**
 * The scene the editor shows, with what is worked out from it kept until what it comes from
 * changes: the text values of the data, and the badges the data leaves out of the picture. The
 * canvas, the layer column and the properties panel all read them, so they are worked out once
 * for each change of the scene and not once for each reader.
 */

import type { ThumbnailData, ThumbnailDesign, ThumbnailElement, ThumbnailFacts } from '@ord/core';
import { thumbnailData } from '@ord/core';
import { undrawnBadges } from './render.ts';
import type { EditorScene, ThumbnailPictures, UndrawnBadges } from './render.ts';

/** What the last scene's data was worked out from, and the results. */
interface Held {
  readonly facts: Readonly<ThumbnailFacts>;
  readonly fields: ThumbnailDesign['fields'];
  readonly player: ThumbnailDesign['player'];
  readonly data: ThumbnailData;
  readonly layers: readonly ThumbnailElement[] | null;
  readonly undrawn: UndrawnBadges;
}

export class SceneCache {
  private held: Held | null = null;

  /** The scene of `design` read from `facts`, drawn with `pictures`. */
  scene(
    design: Readonly<ThumbnailDesign>,
    facts: Readonly<ThumbnailFacts>,
    pictures: ThumbnailPictures,
  ): EditorScene {
    let held = this.held;
    if (
      held === null ||
      held.facts !== facts ||
      held.fields !== design.fields ||
      held.player !== design.player
    ) {
      held = {
        facts,
        fields: design.fields,
        player: design.player,
        data: thumbnailData(facts, design.fields, design.player),
        layers: null,
        undrawn: new Map(),
      };
    }
    if (held.layers !== design.layers) {
      held = { ...held, layers: design.layers, undrawn: undrawnBadges(design, held.data) };
    }
    this.held = held;
    return { design, data: held.data, pictures, undrawn: held.undrawn };
  }
}
