/**
 * Whether a style draws the images of a skin, which is what gives its clips a choice of skin
 * (`Skin`, `Ignore beatmap skin`): the application's own styles that draw the skin's HUD (they
 * need `skin`) and the classic countdown, which draws the skin's numbers. A style pack never
 * reads a skin's images.
 */

import { resolveStyle } from './registry.ts';
import type { StyleDefinition, StyleRegistry } from './registry.ts';
import type { StyledType } from './element-types.ts';

/** The countdown draws the skin's numbers without the styles' `skin` need. */
const SKIN_COUNTDOWN = 'builtin:countdown.classic';

/** Whether `style` draws the images of a skin. */
export function styleDrawsSkin(style: Readonly<Pick<StyleDefinition, 'id' | 'needs'>>): boolean {
  return style.needs.includes('skin') || style.id === SKIN_COUNTDOWN;
}

/**
 * Whether a clip of `type` drawn in the style `styleId` (as it is drawn: a style the registry
 * lacks is the type's default) draws the images of a skin.
 */
export function clipDrawsSkin(
  styles: StyleRegistry,
  clip: Readonly<{ type: StyledType; styleId: string }>,
): boolean {
  const { style } = resolveStyle(styles, clip.type, clip.styleId);
  return style !== null && styleDrawsSkin(style);
}
