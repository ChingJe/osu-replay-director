/**
 * Reading a PNG file's structure (https://www.w3.org/TR/png-3/): the signature, then chunks, each
 * with its CRC checked, from `IHDR` (the size and pixel format) through one or more `IDAT` (the
 * compressed pixels) to `IEND`. The pixels themselves are compressed with zlib; inflating them
 * (`pngScanlines` says how many bytes each row must give) is the reader's that has zlib.
 *
 * An animated PNG is read as the still picture it shows where animation is not supported (its
 * first frame); its other frames are not used.
 */

import { ByteReader, damaged } from './bytes.ts';
import type { ImageInfo } from './image-info.ts';

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** Channels of each colour type, and the bit depths it may have. */
const COLOUR_TYPES: Readonly<Record<number, { channels: number; depths: readonly number[] }>> = {
  0: { channels: 1, depths: [1, 2, 4, 8, 16] },
  2: { channels: 3, depths: [8, 16] },
  3: { channels: 1, depths: [1, 2, 4, 8] },
  4: { channels: 2, depths: [8, 16] },
  6: { channels: 4, depths: [8, 16] },
};

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** What inflating a PNG's pixels needs: the compressed data and the rows it must give. */
export interface PngPixels {
  /** The `IDAT` chunks' data, in order (one zlib stream). */
  readonly data: readonly Uint8Array[];
  readonly width: number;
  readonly height: number;
  /** Bits per pixel (channels × bit depth). */
  readonly bitsPerPixel: number;
  readonly interlaced: boolean;
}

/**
 * The length of each row the inflated pixels hold, in order, each with its filter byte: one
 * pass of `height` rows, or the seven passes of Adam7 interlacing (passes without pixels have no
 * rows).
 */
export function pngScanlines(pixels: Readonly<PngPixels>): number[] {
  const rowBytes = (width: number) => 1 + Math.ceil((width * pixels.bitsPerPixel) / 8);
  if (!pixels.interlaced) return new Array<number>(pixels.height).fill(rowBytes(pixels.width));
  // Adam7: each pass's first column and row and its steps across and down.
  const passes = [
    [0, 0, 8, 8],
    [4, 0, 8, 8],
    [0, 4, 4, 8],
    [2, 0, 4, 4],
    [0, 2, 2, 4],
    [1, 0, 2, 2],
    [0, 1, 1, 2],
  ] as const;
  const rows: number[] = [];
  for (const [x, y, dx, dy] of passes) {
    const width = Math.ceil((pixels.width - x) / dx);
    const height = Math.ceil((pixels.height - y) / dy);
    if (width <= 0 || height <= 0) continue;
    for (let row = 0; row < height; row++) rows.push(rowBytes(width));
  }
  return rows;
}

/** Reads a PNG file's structure; throws an `ImageProblem` when it is not a sound one. */
export function readPng(bytes: Uint8Array): {
  info: ImageInfo;
  pixels: PngPixels;
  /** Where the file's `IEND` chunk ends (bytes after it are not the picture's). */
  end: number;
} {
  const reader = new ByteReader(bytes);
  reader.need(0, SIGNATURE.length);
  if (!SIGNATURE.every((byte, index) => bytes[index] === byte)) throw damaged('no PNG signature');
  let at = SIGNATURE.length;
  let header: Omit<PngPixels, 'data'> | null = null;
  const data: Uint8Array[] = [];
  let ended = false;
  let paletted = false;
  let palette = false;
  while (!ended) {
    const length = reader.u32be(at);
    const type = reader.fourCC(at + 4);
    reader.need(at + 8, length + 4);
    const stored = reader.u32be(at + 8 + length);
    if (crc32(bytes.subarray(at + 4, at + 8 + length)) !== stored) {
      throw damaged(`the ${type.replace(/[^\x20-\x7e]/g, '?')} chunk's checksum is wrong`);
    }
    const body = at + 8;
    if (header === null && type !== 'IHDR') throw damaged('it does not start with IHDR');
    if (type === 'IHDR') {
      if (header !== null || length !== 13) throw damaged('a wrong IHDR chunk');
      const depth = reader.u8(body + 8);
      const colourType = COLOUR_TYPES[reader.u8(body + 9)];
      const interlace = reader.u8(body + 12);
      if (colourType === undefined || !colourType.depths.includes(depth)) {
        throw damaged('an unknown pixel format');
      }
      if (reader.u8(body + 10) !== 0 || reader.u8(body + 11) !== 0 || interlace > 1) {
        throw damaged('an unknown compression, filter or interlace method');
      }
      paletted = reader.u8(body + 9) === 3;
      header = {
        width: reader.u32be(body),
        height: reader.u32be(body + 4),
        bitsPerPixel: colourType.channels * depth,
        interlaced: interlace === 1,
      };
    } else if (type === 'PLTE') {
      palette = true;
    } else if (type === 'IDAT') {
      // A picture of palette indices (colour type 3) cannot be drawn without its palette.
      if (paletted && !palette) throw damaged('no palette');
      data.push(bytes.subarray(body, body + length));
    } else if (type === 'IEND') {
      ended = true;
    }
    at = body + length + 4;
  }
  if (header === null || data.length === 0) throw damaged('it has no pixels');
  return {
    info: {
      type: 'png',
      width: header.width,
      height: header.height,
      frames: 1,
      durations: [],
      plays: 1,
    },
    pixels: { ...header, data },
    end: at,
  };
}
