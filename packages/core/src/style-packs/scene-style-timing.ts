/**
 * How long a scene style's card is made for and when its entrance is done (`sceneStyleTiming`):
 * what the inspector's Length row, the card clip's mark on the time line and the background clip
 * under a new card say: the pack's own, built in or installed.
 *
 * One of four scene timing modules: `style-packs/scene-timing.ts` resolves a pack's timing and
 * clock; this one finds it by style id; in `web`, `scenes/drawn-timing.ts` applies it to the style
 * drawn now and `scenes/scene-timing.ts` is the card's entrance and exit motion.
 */

import type { InstalledStylePack } from '../api-style-packs.ts';
import type { CardBehind } from '../scenes/card-behind.ts';
import { BUILTIN_PACKS } from './builtin/index.ts';
import { sceneTimingOf } from './scene-timing.ts';
import type { ResolvedSceneTiming } from './scene-timing.ts';

/**
 * The timing of the scene style `styleId`: that of the pack in `packs` with the id, or of the
 * built-in pack; null when there is none, or the pack is not a scene's.
 */
export function sceneStyleTiming(
  styleId: string,
  packs: readonly Pick<InstalledStylePack, 'manifest'>[],
): ResolvedSceneTiming | null {
  const pack =
    packs.find((entry) => entry.manifest.id === styleId) ??
    BUILTIN_PACKS.find((entry) => entry.manifest.id === styleId);
  if (pack !== undefined) {
    const { manifest } = pack;
    return manifest.scene === undefined
      ? null
      : sceneTimingOf({ root: manifest.root, scene: manifest.scene });
  }
  return null;
}

/** What a card in the built-in style `styleId` does to a play it lies over: as much as to a background clip under it. */
export function builtinBehind(styleId: string): CardBehind | undefined {
  const timing = sceneStyleTiming(styleId, []);
  return timing === null ? undefined : { dim: timing.background.dim, blur: timing.background.blur };
}

/**
 * Where in a clip `length` ms long the entrance of a scene is done: the style's `settle`, earlier
 * in proportion when the clip is shorter than the style's natural length (its time runs faster;
 * see `sceneClock`). 0 for a clip with no length.
 */
export function sceneSettleAt(
  timing: Pick<ResolvedSceneTiming, 'natural' | 'settle'>,
  length: number,
): number {
  return length > 0 ? timing.settle * Math.min(1, length / timing.natural) : 0;
}
