/**
 * The size a picture's header states, read without checking anything else about the file. The
 * pictures inside somebody else's skin or beatmap are shown by the browser's decoder, which is
 * more forgiving than the strict readers of the pictures a user adds: a JPEG cut short, a PNG
 * with a wrong checksum in a colour profile, or a BMP are all shown. What must be refused is a
 * size that would exhaust memory, and that is all these functions look for.
 */

import { assetTypeOfBytes } from '../asset-magic.ts';

/** A picture's width and height in pixels, as its header states them. */
export interface StatedSize {
  width: number;
  height: number;
}

const view = (bytes: Uint8Array): DataView =>
  new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

/** PNG: the IHDR chunk follows the 8-byte signature. */
function pngSize(bytes: Uint8Array): StatedSize | null {
  if (bytes.length < 24 || view(bytes).getUint32(12) !== 0x49484452) return null;
  return { width: view(bytes).getUint32(16), height: view(bytes).getUint32(20) };
}

/** Frame headers of every kind of JPEG (baseline, progressive, lossless, arithmetic). */
function isStartOfFrame(marker: number): boolean {
  return marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
}

/** JPEG: the first frame header, found by stepping over the segments before it. */
function jpegSize(bytes: Uint8Array): StatedSize | null {
  const data = view(bytes);
  let at = 2;
  while (at + 4 <= bytes.length) {
    if (bytes[at] !== 0xff) return null;
    const marker = bytes[at + 1]!;
    if (marker === 0xff) {
      at += 1; // fill byte
      continue;
    }
    if (isStartOfFrame(marker)) {
      if (at + 9 > bytes.length) return null;
      return { width: data.getUint16(at + 7), height: data.getUint16(at + 5) };
    }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      at += 2; // no length
      continue;
    }
    if (marker === 0xda || marker === 0xd9) return null; // scan or end before any frame header
    at += 2 + data.getUint16(at + 2);
  }
  return null;
}

/** GIF: the logical screen follows the 6-byte signature. */
function gifSize(bytes: Uint8Array): StatedSize | null {
  if (bytes.length < 10) return null;
  return { width: view(bytes).getUint16(6, true), height: view(bytes).getUint16(8, true) };
}

/** WebP: the first chunk is a lossy, lossless or extended header. */
function webpSize(bytes: Uint8Array): StatedSize | null {
  if (bytes.length < 30) return null;
  const data = view(bytes);
  const chunk = String.fromCharCode(bytes[12]!, bytes[13]!, bytes[14]!, bytes[15]!);
  if (chunk === 'VP8 ') {
    return { width: data.getUint16(26, true) & 0x3fff, height: data.getUint16(28, true) & 0x3fff };
  }
  if (chunk === 'VP8L') {
    if (bytes[20] !== 0x2f) return null;
    const bits = data.getUint32(21, true);
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
  }
  if (chunk === 'VP8X') {
    const u24 = (at: number): number => bytes[at]! | (bytes[at + 1]! << 8) | (bytes[at + 2]! << 16);
    return { width: u24(24) + 1, height: u24(27) + 1 };
  }
  return null;
}

/** BMP: the size is in the DIB header after the 14-byte file header (the height may be negative). */
function bmpSize(bytes: Uint8Array): StatedSize | null {
  if (bytes.length < 26) return null;
  const data = view(bytes);
  const headerBytes = data.getUint32(14, true);
  if (headerBytes === 12)
    return { width: data.getUint16(18, true), height: data.getUint16(20, true) };
  if (headerBytes < 16 || bytes.length < 26) return null;
  return { width: Math.abs(data.getInt32(18, true)), height: Math.abs(data.getInt32(22, true)) };
}

/**
 * The size `bytes` state, for a PNG, JPEG, GIF, WebP or BMP; null when the kind is none of
 * those or its header cannot be read.
 */
export function statedSize(bytes: Uint8Array): StatedSize | null {
  switch (assetTypeOfBytes(bytes)) {
    case 'png':
      return pngSize(bytes);
    case 'jpeg':
      return jpegSize(bytes);
    case 'gif':
      return gifSize(bytes);
    case 'webp':
      return webpSize(bytes);
    default:
      return bytes.length >= 2 && bytes[0] === 0x42 && bytes[1] === 0x4d ? bmpSize(bytes) : null;
  }
}
