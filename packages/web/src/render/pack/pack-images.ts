/** The pictures of a style pack as textures, without the transparent border they may have. */

import { ImageSource, Rectangle, Texture } from 'pixi.js';
import { trimBounds } from '@ord/core';
import type { PixelBounds } from '@ord/core';

export interface PackImage {
  readonly texture: Texture;
  readonly bitmap: ImageBitmap;
}

export interface PackImageLook {
  /** Whether the whole picture is kept: one cut in nine is measured from its own edges. */
  readonly whole: boolean;
  /** Smaller copies for a picture drawn much smaller than it is, whose fine lines flicker without. */
  readonly mipmaps: boolean;
}

/** Transparent pixels kept round a picture, so that its edge fades as it did with the border. */
const EDGE = 1;
/** The same with smaller copies, where a pixel stands for up to this many; parts start on it. */
const MIPMAP_EDGE = 16;

/** The part of a picture to keep, of what `bounds` hold: in steps of `edge`, and one more round it. */
export function keptPart(
  bounds: Readonly<PixelBounds>,
  size: { readonly width: number; readonly height: number },
  edge: number,
): PixelBounds {
  const along = (from: number, length: number, whole: number): [number, number] => {
    const start = Math.max(0, (Math.floor(from / edge) - 1) * edge);
    return [start, Math.min(whole, (Math.ceil((from + length) / edge) + 1) * edge) - start];
  };
  const [x, width] = along(bounds.x, bounds.width, size.width);
  const [y, height] = along(bounds.y, bounds.height, size.height);
  return { x, y, width, height };
}

function boundsOf(bitmap: ImageBitmap): PixelBounds | null {
  const { width, height } = bitmap;
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (context === null) return null;
  context.drawImage(bitmap, 0, 0);
  return trimBounds(context.getImageData(0, 0, width, height).data, width, height, 0);
}

/** The texture is as large as the picture is, whatever part of it is kept. */
export async function loadPackImage(blob: Blob, look: PackImageLook): Promise<PackImage> {
  let bitmap = await createImageBitmap(blob);
  const { width, height } = bitmap;
  const bounds = look.whole ? null : boundsOf(bitmap);
  const part =
    bounds === null
      ? { x: 0, y: 0, width, height }
      : keptPart(bounds, bitmap, look.mipmaps ? MIPMAP_EDGE : EDGE);
  if (part.width < width || part.height < height) {
    const whole = bitmap;
    bitmap = await createImageBitmap(whole, part.x, part.y, part.width, part.height);
    whole.close();
  }
  const source = new ImageSource({
    resource: bitmap,
    alphaMode: 'premultiply-alpha-on-upload',
    scaleMode: 'linear',
    autoGenerateMipmaps: look.mipmaps,
    autoGarbageCollect: false,
  });
  const texture = new Texture({
    source,
    orig: new Rectangle(0, 0, width, height),
    trim: new Rectangle(part.x, part.y, part.width, part.height),
  });
  return { texture, bitmap };
}
