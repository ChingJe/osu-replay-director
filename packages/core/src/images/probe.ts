/**
 * What a picture file is, read from its bytes alone: its kind by its first bytes (never by its
 * name), then its structure by the reader of that kind, then the limits. Only PNG, JPEG, WebP and
 * GIF are taken.
 */

import { assetTypeOfBytes } from '../asset-magic.ts';
import { readGif } from './gif.ts';
import { statedSize } from './header-size.ts';
import { IMAGE_LIMITS, IMAGE_TYPES, ImageProblem, checkImageLimits } from './image-info.ts';
import type { ImageInfo, ImageProbe, ImageType } from './image-info.ts';
import { readJpeg } from './jpeg.ts';
import { readPng } from './png.ts';
import type { PngPixels } from './png.ts';
import { readWebp } from './webp.ts';

/** A picture read: what it is and, for a PNG, its compressed pixels (to inflate and check). */
export interface ImageRead {
  info: ImageInfo;
  png: PngPixels | null;
}

/** The kind of picture `bytes` start as; null when they are no picture taken. */
function imageTypeOfBytes(bytes: Uint8Array): ImageType | null {
  const type = assetTypeOfBytes(bytes);
  return type !== null && (IMAGE_TYPES as readonly string[]).includes(type)
    ? (type as ImageType)
    : null;
}

/**
 * Reads the picture `bytes`: throws an `ImageProblem` (a sentence for the user) when they are not
 * a picture taken, are damaged, or are beyond `IMAGE_LIMITS`. A PNG's limits are checked before
 * its pixels are handed on, so that inflating them never asks for more than the limits allow.
 */
export function readImage(bytes: Uint8Array): ImageRead {
  if (bytes.length > IMAGE_LIMITS.bytes) {
    throw new ImageProblem(`The picture is larger than ${IMAGE_LIMITS.bytes / 1024 / 1024} MB.`);
  }
  const type = imageTypeOfBytes(bytes);
  let read: ImageRead;
  switch (type) {
    case 'png': {
      const png = readPng(bytes);
      read = { info: png.info, png: png.pixels };
      break;
    }
    case 'jpeg':
      read = { info: readJpeg(bytes), png: null };
      break;
    case 'gif':
      read = { info: readGif(bytes), png: null };
      break;
    case 'webp':
      read = { info: readWebp(bytes), png: null };
      break;
    case null:
      throw new ImageProblem('The file is not a PNG, JPEG, WebP or GIF picture.');
  }
  checkImageLimits(read.info);
  return read;
}

/** {@link readImage} as a result instead of an exception. */
export function probeImage(bytes: Uint8Array): ImageProbe {
  try {
    return { ok: true, info: readImage(bytes).info };
  } catch (error) {
    if (error instanceof ImageProblem) return { ok: false, problem: error.message };
    throw error;
  }
}

/**
 * Why a picture that is not the user's own (a skin's or a beatmap's) must not be decoded, or null
 * when it may be: it is beyond `IMAGE_LIMITS` (a file or a size that would exhaust the memory of
 * the page), or it is of no kind a browser would show here or its header cannot be read. Only the
 * size its header states is judged (see {@link statedSize}), so a picture that a browser still
 * shows (a JPEG cut short, a BMP, a wrong checksum in a PNG's colour profile) is not refused.
 * `side` is the longest side taken.
 */
export function imageSizeProblem(
  bytes: Uint8Array,
  side: number = IMAGE_LIMITS.side,
): string | null {
  if (bytes.length > IMAGE_LIMITS.bytes) {
    return `The picture is larger than ${IMAGE_LIMITS.bytes / 1024 / 1024} MB.`;
  }
  const stated = statedSize(bytes);
  if (stated === null) return "The picture's header cannot be read.";
  try {
    checkImageLimits({ type: 'png', ...stated, frames: 1, durations: [], plays: 1 }, side);
    return null;
  } catch (error) {
    if (error instanceof ImageProblem) return error.message;
    throw error;
  }
}
