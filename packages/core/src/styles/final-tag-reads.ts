import { resolveStyle } from './registry.ts';
import type { StyleRegistry, StyledOwner } from './registry.ts';

/** Whether a clip of `type` in the style `styleId` can draw the “Final result” tag. */
export function readsFinalTag(styles: StyleRegistry, clip: Readonly<StyledOwner>): boolean {
  return resolveStyle(styles, clip.type, clip.styleId, clip).style?.reads?.finalTag === true;
}
