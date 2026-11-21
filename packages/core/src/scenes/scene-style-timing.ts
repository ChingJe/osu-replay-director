/**
 * How long a scene style's card is made for and when its entrance is done (`sceneStyleTiming`):
 * what the inspector's Length row, the card clip's mark on the time line and the background clip
 * under a new card say, whether the style is a built-in one (still drawn from a template) or an
 * installed pack's (which says it itself).
 */

import type { InstalledStylePack } from '../api-style-packs.ts';
import { BUILTIN_PACKS } from '../style-pack/builtin/index.ts';
import { sceneTimingOf } from '../style-pack/scene-timing.ts';
import type { ResolvedSceneTiming } from '../style-pack/scene-timing.ts';
import { sceneStyleTemplate } from './scene-styles.ts';

/**
 * The timing of the scene style `styleId`: that of the pack in `packs` with the id, else that of
 * the built-in style's template (its natural length is the template's ideal length; its entrance
 * is done when the last element has appeared); null when it is neither, or the pack is not a
 * scene's.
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
  const template = sceneStyleTemplate(styleId);
  if (template === null) return null;
  return {
    natural: template.idealMs,
    settle: Math.max(0, ...template.elements.map(({ enter }) => enter.delayMs + enter.durationMs)),
    in: template.inMs,
    out: template.outMs,
    background: { ...template.background },
  };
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
