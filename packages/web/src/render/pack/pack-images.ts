/** The pictures of a style pack as textures. */

import { ImageSource, Rectangle, Texture } from 'pixi.js';
import { trimBounds } from '@ord/core';
import type { PixelBounds } from '@ord/core';

export interface PackImage {
  readonly texture: Texture;
  readonly bitmap: ImageBitmap;
}

/** Smaller copies of a picture stand for up to this many of its pixels: a kept part starts on it. */
const STEP = 16;

/** The part of a picture to keep, of what `bounds` hold: in steps, and one more round it. */
export function keptPart(
  bounds: Readonly<PixelBounds>,
  size: { readonly width: number; readonly height: number },
): PixelBounds {
  const along = (from: number, length: number, whole: number): [number, number] => {
    const start = Math.max(0, (Math.floor(from / STEP) - 1) * STEP);
    return [start, Math.min(whole, (Math.ceil((from + length) / STEP) + 1) * STEP) - start];
  };
  const [x, width] = along(bounds.x, bounds.width, size.width);
  const [y, height] = along(bounds.y, bounds.height, size.height);
  return { x, y, width, height };
}

const NOTHING: PixelBounds = { x: 0, y: 0, width: 0, height: 0 };

function boundsOf(bitmap: ImageBitmap): PixelBounds | null {
  const { width, height } = bitmap;
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (context === null) return null;
  context.drawImage(bitmap, 0, 0);
  const { data } = context.getImageData(0, 0, width, height);
  return trimBounds(data, width, height, 0) ?? NOTHING;
}

function sourceOf(bitmap: ImageBitmap, mipmaps: boolean): ImageSource {
  return new ImageSource({
    resource: bitmap,
    alphaMode: 'premultiply-alpha-on-upload',
    scaleMode: 'linear',
    autoGenerateMipmaps: mipmaps,
    autoGarbageCollect: false,
  });
}

export async function loadPackImage(blob: Blob): Promise<PackImage> {
  const bitmap = await createImageBitmap(blob);
  return { texture: new Texture({ source: sourceOf(bitmap, false) }), bitmap };
}

/**
 * A picture of a character: many lie over one another, each mostly transparent, and are drawn
 * much smaller than they are. The texture is as large as the picture, whatever part is kept.
 */
export async function loadCharacterImage(blob: Blob): Promise<PackImage> {
  const whole = await createImageBitmap(blob);
  const { width, height } = whole;
  const bounds = boundsOf(whole);
  const part = bounds === null ? { x: 0, y: 0, width, height } : keptPart(bounds, whole);
  const bitmap = await createImageBitmap(whole, part.x, part.y, part.width, part.height);
  whole.close();
  const texture = new Texture({
    source: sourceOf(bitmap, true),
    orig: new Rectangle(0, 0, width, height),
    trim: new Rectangle(part.x, part.y, part.width, part.height),
  });
  return { texture, bitmap };
}
