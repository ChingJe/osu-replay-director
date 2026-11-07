/**
 * The check a picture passes before the library keeps it, whether the user added it or a style
 * layout preset brought it: core's `readImage` reads its structure (its kind by its first bytes, never
 * its name; no SVG) and applies the limits; a PNG's pixels are then inflated, without keeping
 * them, to check that they give exactly the rows the picture has, each with a known filter. The
 * check never runs a decoder of the system, so that a hostile file is refused before anything
 * decodes it.
 */

import { createInflate } from 'node:zlib';
import { ImageProblem, pngScanlines, readImage } from '@ord/core';
import type { ImageInfo, PngPixels } from '@ord/core';
import { OrdError } from '../errors.ts';

/** The filter types a PNG row may start with. */
const MAX_FILTER = 4;

/**
 * Inflates `pixels` and checks the result is the picture's rows, each starting with a known
 * filter type. Stops as soon as the data gives more than the rows hold.
 */
async function checkPngPixels(pixels: PngPixels): Promise<void> {
  const rows = pngScanlines(pixels);
  const expected = rows.reduce((sum, row) => sum + row, 0);
  const inflate = createInflate();
  let row = 0;
  /** Bytes left of the current row; 0 at a row's start. */
  let left = 0;
  let total = 0;
  const done = new Promise<void>((resolve, reject) => {
    inflate.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > expected) {
        inflate.destroy(new ImageProblem('The picture file is damaged (too many pixels).'));
        return;
      }
      let at = 0;
      while (at < chunk.length) {
        if (left === 0) {
          if (chunk[at]! > MAX_FILTER) {
            inflate.destroy(new ImageProblem('The picture file is damaged (an unknown filter).'));
            return;
          }
          left = rows[row++]!;
        }
        const step = Math.min(left, chunk.length - at);
        left -= step;
        at += step;
      }
    });
    inflate.on('end', resolve);
    inflate.on('error', reject);
  });
  for (const part of pixels.data) inflate.write(part);
  inflate.end();
  try {
    await done;
  } catch (error) {
    if (error instanceof ImageProblem) throw error;
    throw new ImageProblem('The picture file is damaged (its pixels do not inflate).');
  }
  if (total !== expected)
    throw new ImageProblem('The picture file is damaged (pixels are missing).');
}

/**
 * Checks the picture `bytes` (see the module's notes) and tells what it is; UNSUPPORTED_TYPE,
 * with what is wrong, when it is not a picture taken.
 */
export async function checkImage(bytes: Uint8Array): Promise<ImageInfo> {
  try {
    const read = readImage(bytes);
    if (read.png !== null) await checkPngPixels(read.png);
    return read.info;
  } catch (error) {
    if (error instanceof ImageProblem) throw new OrdError('UNSUPPORTED_TYPE', error.message);
    throw error;
  }
}
