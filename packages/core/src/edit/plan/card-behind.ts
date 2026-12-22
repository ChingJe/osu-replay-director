/** How strongly the cards of a frame darken and blur the picture under them. */

import { behindField } from '../../scenes/card-behind.ts';
import { SCENE_DEFAULTS } from '../../style-packs/scene-timing.ts';
import type { VideoClip } from '../edit-timeline.ts';
import type { ClipLayer, Layer } from '../frame-plan.ts';
import { ease, fraction } from './window-math.ts';

/** A clip a track shows, its layer, and its share of the picture (the two of a dissolve share it). */
interface Shown {
  readonly clip: Readonly<VideoClip>;
  readonly layer: ClipLayer;
  readonly share: number;
}

/**
 * The layer that goes under the cards `shown` on track `index`; none when no card changes what is
 * under it at this moment. A card's part is what its opacity, its way in and its way out leave.
 */
export function behindLayers(index: number, shown: readonly Shown[]): Layer[] {
  let dim = 0;
  let blur = 0;
  for (const { clip, layer, share } of shown) {
    if (clip.kind !== 'scene' || layer.kind !== 'scene' || clip.behind === undefined) continue;
    const { sceneTime, sceneDuration, placement } = layer;
    const strength =
      share *
      placement.opacity *
      ease(fraction(sceneTime, SCENE_DEFAULTS.in)) *
      ease(fraction(sceneDuration - sceneTime, SCENE_DEFAULTS.out));
    dim += clip.behind.dim * strength;
    blur += clip.behind.blur * strength;
  }
  const { behind } = behindField({ dim, blur });
  return behind === undefined ? [] : [{ kind: 'behind', track: index, ...behind }];
}
