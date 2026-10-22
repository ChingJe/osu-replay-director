/**
 * Draws every image of a built-in skin style.
 *
 * Sizes follow the osu! skinning conventions. All images are `@2x`:
 *
 * - Elements drawn at the hit-circle scale (circles, approach circle, slider
 *   ball, follow circle, judgements, follow points, combo numbers) use a
 *   circle radius of 64 skin pixels, i.e. `R` = 128 image pixels.
 * - Elements drawn at the screen scale (cursor, spinner, HUD) use skin pixels
 *   of a 768-pixel-high screen, where one osu! pixel is 1.6 skin pixels, i.e.
 *   `K` = 3.2 image pixels.
 *
 * Elements the game tints with the combo colour (hit circle, approach circle,
 * lighting, and the slider ball when `AllowSliderBallTint` is on) are drawn
 * in white so that the tint gives the combo colour.
 *
 * The look of each style is in `images/look.ts`; the drawers by element
 * group in `images/objects.ts`, `images/spinner.ts` and `images/hud.ts`.
 */

import { drawHud, drawScoreFont } from './images/hud.ts';
import { K, looks, screenBlur } from './images/look.ts';
import { drawHitObjects, drawJudgements } from './images/objects.ts';
import { glowReach, square } from './images/paint.ts';
import { drawSpinner } from './images/spinner.ts';
import { disc, type Surface } from './raster.ts';
import type { StyleName } from './styles.ts';

export interface SkinImages {
  /** Image files by file name. */
  images: Map<string, Surface>;
  /** `[Fonts]` overlaps in skin (1x) pixels. */
  hitCircleOverlap: number;
  scoreOverlap: number;
}

/** Draws every image of one style. */
export function drawStyle(style: StyleName): SkinImages {
  const look = looks(style);
  const images = new Map<string, Surface>();
  const add = (name: string, surface: Surface): void => {
    if (images.has(name)) throw new Error(`Duplicate image ${name}`);
    images.set(name, surface);
  };

  const hitCircleOverlap = drawHitObjects(look, style, add);
  const scoreOverlap = drawScoreFont(look, add);
  drawJudgements(look, add);

  // Cursor.
  const cursorReach = style === 'neon' ? 7 * K + glowReach(screenBlur(18)) : 13 * K;
  add(
    'cursor@2x.png',
    square(cursorReach, (s) => look.cursor(s)),
  );
  add(
    'cursortrail@2x.png',
    square(6 * K + 2, (s) => s.fill(disc(s.cx, s.cy, 6 * K), look.trail, { alpha: 0.6 })),
  );

  drawSpinner(look, style, add);
  drawHud(look, add);

  return { images, hitCircleOverlap, scoreOverlap };
}
