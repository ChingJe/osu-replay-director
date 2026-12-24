/**
 * The shadow a theme's `Text shadow` gives the texts of a style (see `themeShadow`), in place of
 * the style's own.
 */

import { STYLE_PACK_LIMITS } from '../../styles/style-pack-limits.ts';
import type { Mutable, TextFrame } from './frame-types.ts';
import { isColour } from './values.ts';
import type { Value } from './values.ts';

/**
 * Gives `frame` the shadow of `theme`, if it sets one. Letters on something the style colours
 * itself (`kept`) have none, and a second print the style writes as its shadow (`printed`) stays
 * under or without it. Nothing is measured again: the shadow takes no room.
 */
export function shadowByTheme(
  frame: Mutable<TextFrame>,
  theme: ReadonlyMap<string, Value>,
  { kept, printed }: { kept: boolean; printed: boolean },
): void {
  const colour = theme.get('theme.textShadow.colour') ?? null;
  if (!isColour(colour)) return;
  if (printed && frame.shadow !== null) frame.print = frame.shadow;
  if (colour.a <= 0 || kept) {
    frame.shadow = null;
    return;
  }
  const part = (name: string): number => theme.get(`theme.textShadow.${name}`) as number;
  const distance = part('distance') * frame.size;
  const radians = (part('angle') * Math.PI) / 180;
  frame.shadow = {
    x: distance * Math.cos(radians),
    y: distance * Math.sin(radians),
    blur: Math.min(STYLE_PACK_LIMITS.shadowBlur, part('blur') * frame.size),
    colour,
    themed: true,
  };
}
