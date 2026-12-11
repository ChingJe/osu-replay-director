/**
 * The decoded pictures of the library kept in memory: the list's thumbnails and the Top plays
 * covers share this one budget, which the Performance setting "Library picture cache" sets. A
 * picture costs its decoded size (width × height × 4 bytes), so the same budget holds many small
 * row thumbnails or few large grid cards.
 */

import { PictureBudget } from './picture-budget.ts';

const BYTES_PER_MB = 1024 * 1024;

/** The budget until the setting is applied (the setting's own default is the same number). */
export const DEFAULT_LIBRARY_PICTURE_MB = 128;

/** The memory a decoded bitmap holds. */
function bitmapBytes(bitmap: { width: number; height: number }): number {
  return bitmap.width * bitmap.height * 4;
}

export const libraryPictures = new PictureBudget<ImageBitmap>({
  limitBytes: DEFAULT_LIBRARY_PICTURE_MB * BYTES_PER_MB,
  sizeOf: bitmapBytes,
  release: (bitmap) => bitmap.close(),
});

/** Gives the library pictures `mb` megabytes (what is over a lowered limit goes at once). */
export function setLibraryPictureLimitMb(mb: number): void {
  libraryPictures.setLimit(mb * BYTES_PER_MB);
}
