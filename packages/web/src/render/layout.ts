/**
 * Screen layout of the gameplay view.
 *
 * Three coordinate spaces are used by the renderer:
 *
 * - **osu! pixels**: the 512x384 playfield every hit object is placed in.
 * - **virtual screen**: stable's 640x480 screen. It is scaled to fit inside
 *   the viewport (`min(height / 480, width / 640)`) and centred both ways, so
 *   it is never cropped; the playfield sits centred in it and 8 virtual
 *   pixels lower. One virtual pixel equals one osu! pixel.
 * - **skin pixels**: pixels of a normal-resolution (non-`@2x`) skin image,
 *   which are screen pixels when the virtual screen is 768 screen pixels high.
 *
 * The HUD is laid out in skin pixels but anchored to the edges of the real
 * viewport, not of the virtual screen.
 */

export const VIRTUAL_WIDTH = 640;
export const VIRTUAL_HEIGHT = 480;
const PLAYFIELD_WIDTH = 512;
export const PLAYFIELD_HEIGHT = 384;
/** How far below the centre of the virtual screen the playfield is centred. */
export const PLAYFIELD_Y_SHIFT = 8;
/** Viewport height at which one skin pixel is one screen pixel. */
const SKIN_REFERENCE_HEIGHT = 768;
/** Skin pixels to virtual pixels (480 / 768). */
export const SKIN_TO_VIRTUAL = VIRTUAL_HEIGHT / SKIN_REFERENCE_HEIGHT;

export interface Layout {
  /** Viewport size in CSS pixels. */
  readonly width: number;
  readonly height: number;
  /** Screen pixels per virtual pixel and per osu! pixel. */
  readonly scale: number;
  /** Screen pixels per skin pixel. */
  readonly skinScale: number;
  /** Screen position of the top left corner of the virtual screen; never negative. */
  readonly virtualX: number;
  readonly virtualY: number;
  /** Screen position of osu! pixel (0, 0). */
  readonly playfieldX: number;
  readonly playfieldY: number;
}

export function computeLayout(width: number, height: number): Layout {
  const scale = Math.min(height / VIRTUAL_HEIGHT, width / VIRTUAL_WIDTH);
  const virtualX = (width - VIRTUAL_WIDTH * scale) / 2;
  const virtualY = (height - VIRTUAL_HEIGHT * scale) / 2;
  return {
    width,
    height,
    scale,
    skinScale: scale * SKIN_TO_VIRTUAL,
    virtualX,
    virtualY,
    playfieldX: virtualX + ((VIRTUAL_WIDTH - PLAYFIELD_WIDTH) / 2) * scale,
    playfieldY: virtualY + ((VIRTUAL_HEIGHT - PLAYFIELD_HEIGHT) / 2 + PLAYFIELD_Y_SHIFT) * scale,
  };
}

export function osuToScreenX(layout: Layout, x: number): number {
  return layout.playfieldX + x * layout.scale;
}

export function osuToScreenY(layout: Layout, y: number): number {
  return layout.playfieldY + y * layout.scale;
}

export function screenToOsuX(layout: Layout, x: number): number {
  return (x - layout.playfieldX) / layout.scale;
}

export function screenToOsuY(layout: Layout, y: number): number {
  return (y - layout.playfieldY) / layout.scale;
}

/**
 * Scale and offset that make a `sourceWidth` x `sourceHeight` image cover the
 * viewport while keeping its aspect ratio, centred (the background image).
 */
export function coverFit(
  layout: Layout,
  sourceWidth: number,
  sourceHeight: number,
): { scale: number; x: number; y: number } {
  if (sourceWidth <= 0 || sourceHeight <= 0) return { scale: 1, x: 0, y: 0 };
  const scale = Math.max(layout.width / sourceWidth, layout.height / sourceHeight);
  return {
    scale,
    x: (layout.width - sourceWidth * scale) / 2,
    y: (layout.height - sourceHeight * scale) / 2,
  };
}
