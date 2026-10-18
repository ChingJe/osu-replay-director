/**
 * Screen layout of the gameplay view.
 *
 * The renderer draws a fixed-size **output frame** (1920x1080 by default):
 * the picture a video of the play would show. Its contents are laid out in
 * frame pixels only, so the composition never depends on the window; for
 * the preview the whole frame is scaled uniformly to fit the space available
 * and centred (see `fitFrame`).
 *
 * Inside the frame, three more coordinate spaces are used:
 *
 * - **osu! pixels**: the 512x384 playfield every hit object is placed in.
 * - **virtual screen**: stable's 640x480 screen. It is scaled to fit inside
 *   the frame (`min(height / 480, width / 640)`) and centred both ways, so
 *   it is never cropped; the playfield sits centred in it and 8 virtual
 *   pixels lower. One virtual pixel equals one osu! pixel. This is how
 *   stable places the playfield on a widescreen display.
 * - **skin pixels**: pixels of a normal-resolution (non-`@2x`) skin image,
 *   which are frame pixels when the frame is 768 pixels high.
 *
 * The HUD is laid out in skin pixels but anchored to the edges of the
 * output frame, not of the virtual screen.
 */

/** Size of the output frame in its own pixels. */
export interface FrameSize {
  readonly width: number;
  readonly height: number;
}

/**
 * The default output frame: 16:9 at 1920x1080. Every element is positioned
 * in these pixels; a different output resolution only changes this size.
 */
export const OUTPUT_FRAME: FrameSize = Object.freeze({ width: 1920, height: 1080 });

/** Where the output frame is shown in the space available for it. */
export interface FrameFit {
  /** Size of the shown frame in CSS pixels (whole pixels, same aspect within a pixel). */
  readonly width: number;
  readonly height: number;
  /** Offset of the frame from the top left corner of the available space. */
  readonly x: number;
  readonly y: number;
  /** CSS pixels per frame pixel. */
  readonly scale: number;
}

/**
 * Fits `frame` into a `width` x `height` area: as large as possible without
 * cropping, keeping its aspect ratio, and centred; the rest of the area is
 * left as bars (letterbox or pillarbox). The shown size is rounded down to
 * whole CSS pixels and never smaller than 1 x 1.
 */
export function fitFrame(width: number, height: number, frame: FrameSize = OUTPUT_FRAME): FrameFit {
  const availableWidth = Math.max(1, width);
  const availableHeight = Math.max(1, height);
  const aspect = frame.width / frame.height;
  let fitWidth: number;
  let fitHeight: number;
  if (availableWidth / availableHeight > aspect) {
    // Wider than the frame: full height, bars left and right.
    fitHeight = Math.max(1, Math.floor(availableHeight));
    fitWidth = Math.max(1, Math.min(Math.floor(availableWidth), Math.round(fitHeight * aspect)));
  } else {
    fitWidth = Math.max(1, Math.floor(availableWidth));
    fitHeight = Math.max(1, Math.min(Math.floor(availableHeight), Math.round(fitWidth / aspect)));
  }
  return {
    width: fitWidth,
    height: fitHeight,
    x: Math.floor((availableWidth - fitWidth) / 2),
    y: Math.floor((availableHeight - fitHeight) / 2),
    scale: fitWidth / frame.width,
  };
}

export const VIRTUAL_WIDTH = 640;
export const VIRTUAL_HEIGHT = 480;
const PLAYFIELD_WIDTH = 512;
export const PLAYFIELD_HEIGHT = 384;
/** How far below the centre of the virtual screen the playfield is centred. */
export const PLAYFIELD_Y_SHIFT = 8;
/** Frame height at which one skin pixel is one frame pixel. */
const SKIN_REFERENCE_HEIGHT = 768;
/** Skin pixels to virtual pixels (480 / 768). */
export const SKIN_TO_VIRTUAL = VIRTUAL_HEIGHT / SKIN_REFERENCE_HEIGHT;

/**
 * The layout of the output frame's contents. "Screen" below means frame
 * pixels: the renderer scales the whole frame for display.
 */
export interface Layout {
  /** Frame size. */
  readonly width: number;
  readonly height: number;
  /** Frame pixels per virtual pixel and per osu! pixel. */
  readonly scale: number;
  /** Frame pixels per skin pixel. */
  readonly skinScale: number;
  /** Frame position of the top left corner of the virtual screen; never negative. */
  readonly virtualX: number;
  readonly virtualY: number;
  /** Frame position of osu! pixel (0, 0). */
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
 * frame while keeping its aspect ratio, centred (the background image).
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
