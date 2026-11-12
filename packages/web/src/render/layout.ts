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
 *
 * A layout may place the playfield itself (`computeLayout`'s `playfield`): then the playfield,
 * and with it the hit objects, the cursor and the spinners, are moved and scaled; the HUD and
 * the background stay with the frame.
 */

import { PLAYFIELD_HEIGHT, PLAYFIELD_WIDTH, referenceScale, toFrameRect } from '@ord/core';
import type { Anchor, LayoutRect } from '@ord/core';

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
  /** CSS pixels per frame pixel. */
  readonly scale: number;
}

/**
 * Fits `frame` into a `width` x `height` area: as large as possible without
 * cropping, keeping its aspect ratio; the page centres it and leaves the rest
 * of the area as bars (letterbox or pillarbox). The shown size is rounded down to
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
    scale: fitWidth / frame.width,
  };
}

export const VIRTUAL_WIDTH = 640;
export const VIRTUAL_HEIGHT = 480;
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
  /**
   * Frame pixels per skin pixel of the HUD: by the frame's size, whatever the playfield's (what
   * is drawn in the playfield, the cursor among them, goes by `scale`).
   */
  readonly skinScale: number;
  /**
   * Frame position of the top left corner of the virtual screen: never negative in stable's
   * layout; a playfield the layout places near or past an edge can put it outside the frame.
   */
  readonly virtualX: number;
  readonly virtualY: number;
  /** Frame position of osu! pixel (0, 0). */
  readonly playfieldX: number;
  readonly playfieldY: number;
}

/** Where the playfield is in the virtual screen: osu! pixel (0, 0) in virtual pixels. */
const PLAYFIELD_IN_VIRTUAL = {
  x: (VIRTUAL_WIDTH - PLAYFIELD_WIDTH) / 2,
  y: (VIRTUAL_HEIGHT - PLAYFIELD_HEIGHT) / 2 + PLAYFIELD_Y_SHIFT,
} as const;

/** Frame pixels per skin pixel of the HUD in a `width` x `height` frame. */
function frameSkinScale(width: number, height: number): number {
  return Math.min(height / VIRTUAL_HEIGHT, width / VIRTUAL_WIDTH) * SKIN_TO_VIRTUAL;
}

/**
 * The layout of a `width` x `height` frame. Without `playfield`, stable's: the virtual screen
 * fitted into the frame and centred. With it, the playfield (its 512x384 osu! pixels) fills
 * `playfield`, a rectangle of the 1920x1080 reference frame placed by `anchor` (core's
 * `toFrameRect`): its width sets the scale (the height follows, 4:3), its top left corner is
 * osu! pixel (0, 0), and the virtual screen (the spinners') keeps its place around it.
 */
export function computeLayout(
  width: number,
  height: number,
  playfield: LayoutRect | null = null,
  anchor: Anchor = 'auto',
): Layout {
  if (playfield !== null) {
    const placed = toFrameRect(playfield, width, height, anchor);
    const scale = placed.width / PLAYFIELD_WIDTH;
    return {
      width,
      height,
      scale,
      skinScale: frameSkinScale(width, height),
      virtualX: placed.x - PLAYFIELD_IN_VIRTUAL.x * scale,
      virtualY: placed.y - PLAYFIELD_IN_VIRTUAL.y * scale,
      playfieldX: placed.x,
      playfieldY: placed.y,
    };
  }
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
    playfieldX: virtualX + PLAYFIELD_IN_VIRTUAL.x * scale,
    playfieldY: virtualY + PLAYFIELD_IN_VIRTUAL.y * scale,
  };
}

/** The playfield's box in the 1920x1080 reference frame, before anything turns it. */
export function playfieldBox(layout: Readonly<Layout>): LayoutRect {
  const scale = referenceScale(layout.height);
  return {
    x: layout.playfieldX / scale,
    y: layout.playfieldY / scale,
    width: (PLAYFIELD_WIDTH * layout.scale) / scale,
    height: (PLAYFIELD_HEIGHT * layout.scale) / scale,
  };
}

export function osuToScreenX(layout: Layout, x: number): number {
  return layout.playfieldX + x * layout.scale;
}

export function osuToScreenY(layout: Layout, y: number): number {
  return layout.playfieldY + y * layout.scale;
}

/**
 * Scale and offset that make a `sourceWidth` x `sourceHeight` image cover the
 * frame while keeping its aspect ratio, centred (the background image).
 */
export function coverFit(
  layout: Pick<Layout, 'width' | 'height'>,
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
