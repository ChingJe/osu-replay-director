/** Which loaded skin a part of the video's HUD is made with. */

import type { PartLook, SkinSource, StackedLook, VideoLook } from '../types.ts';

/**
 * The loaded skin the part of `part` draws the skin's pictures with: that of its environment when
 * `look` has it loaded; null where the renderer's own skin is meant (the part draws none, or its
 * environment is not loaded).
 */
export function skinSourceOf(
  part: Readonly<PartLook | StackedLook>,
  look: Readonly<Pick<VideoLook, 'skinOf'>>,
): SkinSource | null {
  return part.environment === undefined ? null : (look.skinOf?.(part.environment) ?? null);
}
