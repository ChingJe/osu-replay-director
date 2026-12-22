import { resolveStyle } from './registry.ts';
import type { StyleRegistry } from './registry.ts';
import type { StyledType } from './element-types.ts';

/** Whether a clip of `type` in the style `styleId` can draw the “Final result” tag. */
export function readsFinalTag(
  styles: StyleRegistry,
  clip: Readonly<{ type: StyledType; styleId: string }>,
): boolean {
  return resolveStyle(styles, clip.type, clip.styleId).style?.reads?.finalTag === true;
}
