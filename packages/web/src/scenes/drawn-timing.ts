/**
 * The timing of the style a card is drawn in now (its natural length, when its entrance is
 * done): what the inspector and the timeline say of a card clip. A card whose own style is not
 * installed is drawn in the scene's default, and that is the timing.
 *
 * One of four scene timing modules: this one picks the style a scene is drawn in and asks `core`
 * (`style-packs/scene-style-timing.ts`, built on `style-packs/scene-timing.ts`) for its timing;
 * `scene-timing.ts` here is the card's entrance and exit motion.
 */

import { resolveSceneChoice, sceneClock, sceneStyleTiming } from '@ord/core';
import type { ResolvedSceneTiming, SceneChoice, SceneKind } from '@ord/core';
import { cardTimedLength, shapeOf } from '@ord/core/edit';
import type { EditTimeline, SceneClip } from '@ord/core/edit';
import { currentStyles, installedPacks } from '../render/pack/installed-packs.ts';

/** The timing of the card `look` (a card clip's scene, style and options) as drawn; null only for a style that has none (none is). */
export function drawnSceneTiming(
  look: Readonly<SceneChoice & { scene: SceneKind }>,
  video: Readonly<Pick<EditTimeline, 'shape'>>,
): ResolvedSceneTiming | null {
  const { styleId } = resolveSceneChoice(look.scene, look, currentStyles(), shapeOf(video)).choice;
  return sceneStyleTiming(styleId, installedPacks());
}

/** The length the card of `clip` is timed by in `timeline`, in the style drawn now. */
export function drawnTimedLength(
  timeline: Readonly<Pick<EditTimeline, 'video' | 'shape'>>,
  clip: Readonly<SceneClip>,
): number {
  return cardTimedLength(timeline, clip, currentStyles());
}

/**
 * What the inspector says of a card's length against its style: the clip's length, then either
 * how much faster the style's animations run (the card is shorter than the style's natural
 * length) or the natural length. `cardMs` is the length the card is timed by
 * (`drawnTimedLength`).
 */
export function lengthText(
  clipMs: number,
  cardMs: number,
  timing: Pick<ResolvedSceneTiming, 'natural'>,
): { length: string; note: string } {
  const seconds = (ms: number): string => `${(ms / 1000).toFixed(1)} s`;
  const { rate } = sceneClock({ natural: timing.natural, out: 0 }, 0, cardMs);
  return {
    length: seconds(clipMs),
    note: rate > 1 ? `animations ×${rate.toFixed(2)}` : `natural ${seconds(timing.natural)}`,
  };
}
