/**
 * What the monitor's picking reads of the picture the renderer draws: how opaque a picture or
 * video element is at a point (the frame of its file now, fitted into its box as the element
 * fits it), and where the lines of a text element are. The renderer is asked, not the screen: a
 * point is read from the decoded frame, never from the canvas.
 *
 * A still frame's opacity is read from a mask made from its decoded image the first time it is
 * asked for (kept as long as the frame is; each cell holds the highest opacity it covers); a frame of a video, which changes, is read at one
 * point through a one-pixel canvas.
 */

import type { LayoutRect, PlacedElement } from '@ord/core';
import type { Texture } from 'pixi.js';
import type { AssetMedia } from '../render/media/asset-media.ts';
import type { AlphaQuery, PickSurface } from './monitor-pick.ts';

/** The longest side of a mask, pixels: a thin frame of a large picture is still in it. */
const MASK_SIDE = 1024;

interface Mask {
  readonly width: number;
  readonly height: number;
  /** The opacity of each pixel, 0–255, by rows. */
  readonly alpha: Uint8ClampedArray;
}

/** A canvas to read pixels from; null where there is none (tests without a DOM). */
function readableCanvas(width: number, height: number): CanvasRenderingContext2D | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas.getContext('2d', { willReadFrequently: true });
}

/** What a texture was made from, when that is something a canvas can draw. */
function drawable(texture: Texture): CanvasImageSource | null {
  const resource: unknown = texture.source.resource;
  if (typeof ImageBitmap !== 'undefined' && resource instanceof ImageBitmap) return resource;
  if (typeof HTMLCanvasElement !== 'undefined' && resource instanceof HTMLCanvasElement) {
    return resource;
  }
  return null;
}

/** The masks of decoded still images, forgotten with the images. */
const masks = new WeakMap<object, Mask | null>();

/** How many rows of a picture are read at once when its mask is made. */
const BAND_ROWS = 256;

/**
 * The mask of a decoded still image: for each of its (at most {@link MASK_SIDE}) cells the highest
 * opacity of the pixels it covers, so that a thin border of a large picture stays in it. Made a
 * band of rows at a time, which keeps what is read small.
 */
function maskOf(image: CanvasImageSource & { width: number; height: number }): Mask | null {
  const known = masks.get(image);
  if (known !== undefined) return known;
  const { width: source, height: rows } = image;
  const scale = Math.min(1, MASK_SIDE / Math.max(source, rows));
  const width = Math.max(1, Math.round(source * scale));
  const height = Math.max(1, Math.round(rows * scale));
  const context = readableCanvas(source, Math.min(BAND_ROWS, rows));
  let mask: Mask | null = null;
  if (context !== null) {
    const alpha = new Uint8ClampedArray(width * height);
    for (let top = 0; top < rows; top += BAND_ROWS) {
      const band = Math.min(BAND_ROWS, rows - top);
      context.clearRect(0, 0, source, BAND_ROWS);
      context.drawImage(image, 0, top, source, band, 0, 0, source, band);
      const { data } = context.getImageData(0, 0, source, band);
      for (let y = 0; y < band; y++) {
        const row = Math.min(height - 1, Math.floor(((top + y) / rows) * height)) * width;
        for (let x = 0; x < source; x++) {
          const at = row + Math.min(width - 1, Math.floor((x / source) * width));
          const opacity = data[(y * source + x) * 4 + 3]!;
          if (opacity > alpha[at]!) alpha[at] = opacity;
        }
      }
    }
    mask = { width, height, alpha };
  }
  masks.set(image, mask);
  return mask;
}

/** One pixel of a canvas, reused for the reads of a video's frame. */
let pixel: CanvasRenderingContext2D | null | undefined;

/** The opacity (0–255) of the pixel (`x`, `y`) of `image`, drawn through a one-pixel canvas. */
function alphaOfPixel(image: CanvasImageSource, x: number, y: number): number | null {
  pixel ??= readableCanvas(1, 1);
  if (pixel === null) return null;
  pixel.clearRect(0, 0, 1, 1);
  pixel.drawImage(image, x, y, 1, 1, 0, 0, 1, 1);
  return pixel.getImageData(0, 0, 1, 1).data[3]!;
}

/** How a picture is fitted into its element's box. */
type Fit = 'contain' | 'cover' | 'stretch';

/**
 * Where the point (`x`, `y`) of a box `width`×`height` is in a picture of `picture`'s size fitted
 * into it by `fit`: the pixel of the picture, or null when it falls outside the picture (the bars
 * a contained picture leaves).
 */
export function pictureSpot(
  query: Readonly<Pick<AlphaQuery, 'x' | 'y' | 'width' | 'height'>>,
  picture: { readonly width: number; readonly height: number },
  fit: Fit,
): { x: number; y: number } | null {
  if (picture.width <= 0 || picture.height <= 0) return null;
  let scaleX = query.width / picture.width;
  let scaleY = query.height / picture.height;
  if (fit !== 'stretch') {
    const scale = fit === 'contain' ? Math.min(scaleX, scaleY) : Math.max(scaleX, scaleY);
    scaleX = scale;
    scaleY = scale;
  }
  const x = (query.x - (query.width - picture.width * scaleX) / 2) / scaleX;
  const y = (query.y - (query.height - picture.height * scaleY) / 2) / scaleY;
  if (x < 0 || y < 0 || x >= picture.width || y >= picture.height) return null;
  return { x, y };
}

/** The renderer's side of picking: what it draws of the elements. */
export interface PickSurfaceHost {
  /** The window's pictures and videos (looked at, not used). */
  readonly media: Pick<AssetMedia, 'peek' | 'peekVideo'>;
  /** The layout's elements by id, now. */
  element(id: string): Readonly<PlacedElement> | undefined;
  /** The renderer's lines of the text element `id` over a card or the gameplay (`GameRenderer.textLines`). */
  textLines(id: string, onCard: boolean): LayoutRect[] | null;
}

function fitOf(element: Readonly<PlacedElement>): Fit {
  if (element.styleId === 'builtin:logo.picture') return 'contain';
  const { fit } = element.options;
  return fit === 'cover' || fit === 'stretch' ? fit : 'contain';
}

/** The texture an element shows `clock` ms into its file; null when none is there yet. */
function textureOf(
  host: PickSurfaceHost,
  element: Readonly<PlacedElement>,
  clock: number,
): Texture | null {
  const file = element.options.file;
  if (typeof file !== 'string' || file === '') return null;
  if (element.type === 'video') {
    return host.media.peekVideo(file)?.textureAt(clock, element.options.loop === true) ?? null;
  }
  return host.media.peek(file)?.textureAt(clock) ?? null;
}

export function createPickSurface(host: PickSurfaceHost): PickSurface {
  return {
    alphaAt(query) {
      const element = host.element(query.elementId);
      if (element === undefined) return null;
      const texture = textureOf(host, element, query.clock ?? 0);
      if (texture === null) return null;
      const image = drawable(texture);
      if (image === null) return null;
      const size = image as { width: number; height: number };
      const spot = pictureSpot(query, size, fitOf(element));
      if (spot === null) return 0;
      if (element.type === 'video') {
        const alpha = alphaOfPixel(image, Math.floor(spot.x), Math.floor(spot.y));
        return alpha === null ? null : alpha / 255;
      }
      const mask = maskOf(image as CanvasImageSource & { width: number; height: number });
      if (mask === null) return null;
      const column = Math.min(mask.width - 1, Math.floor((spot.x / size.width) * mask.width));
      const row = Math.min(mask.height - 1, Math.floor((spot.y / size.height) * mask.height));
      return mask.alpha[row * mask.width + column]! / 255;
    },
    textLines: (id, onCard) => host.textLines(id, onCard),
  };
}
