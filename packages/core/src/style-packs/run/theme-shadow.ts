/**
 * The shadow a theme's `Text shadow` gives the texts of a style (see `themeShadow`), in place of
 * the style's own.
 */

import { STYLE_PACK_LIMITS } from '../../styles/style-pack-limits.ts';
import type { ComponentTheme } from '../../theme/theme.ts';
import type { FrameShadow, Mutable, TextFrame } from './frame-types.ts';
import { colourOfHex, isColour } from './values.ts';
import type { Value } from './values.ts';

/**
 * The soft shadow the Freeze effect draws under the line below its stamp while the theme sets no
 * text shadow, in px of the stamp's 1920 × 1080 frame; null at a strength of 0.
 */
export function freezeLineShadow(theme: Readonly<ComponentTheme>): FrameShadow | null {
  const a = theme.text.shadow;
  return a > 0 ? { x: 0, y: 2, blur: 8, colour: { ...colourOfHex('#000000')!, a } } : null;
}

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
