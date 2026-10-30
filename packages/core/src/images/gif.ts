/**
 * Reading a GIF file (https://www.w3.org/Graphics/GIF/spec-gif89a.txt): the header, the logical
 * screen and its colour table, then blocks to the trailer: extensions (the graphic control
 * extension gives the next frame's delay; the `NETSCAPE2.0` application extension how often the
 * animation loops) and images. Each image's LZW-compressed pixels are decoded (counting the
 * pixels, not keeping them) to check that they are sound.
 */

import { ByteReader, damaged } from './bytes.ts';
import { IMAGE_LIMITS, ImageProblem, frameDuration } from './image-info.ts';
import type { ImageInfo } from './image-info.ts';

const EXTENSION = 0x21;
const IMAGE = 0x2c;
const TRAILER = 0x3b;
const GRAPHIC_CONTROL = 0xf9;
const APPLICATION = 0xff;
const MAX_CODE_BITS = 12;

/** The data sub-blocks from `at` joined, and where the block after them starts. */
function subBlocks(reader: ByteReader, at: number): { data: Uint8Array[]; end: number } {
  const data: Uint8Array[] = [];
  for (;;) {
    const size = reader.u8(at);
    at++;
    if (size === 0) return { data, end: at };
    data.push(reader.slice(at, size));
    at += size;
  }
}

/**
 * Decodes one image's LZW codes (`minimum` bits per colour) and returns how many pixels they
 * give; throws on a code that cannot be (one not yet in the table, a stream without codes) and
 * as soon as they give more than the image's `area`. `lengths` is the table to count in (one for
 * every image, so that a file of many images does not make as many tables).
 */
function lzwPixelCount(
  blocks: readonly Uint8Array[],
  minimum: number,
  area: number,
  lengths: Uint32Array,
): number {
  if (minimum < 2 || minimum > 8) throw damaged('a wrong LZW code size');
  const clear = 1 << minimum;
  const end = clear + 1;
  let size = clear + 2;
  let bits = minimum + 1;
  let previous = -1;
  let pixels = 0;
  let buffer = 0;
  let buffered = 0;
  for (const block of blocks) {
    for (const byte of block) {
      buffer |= byte << buffered;
      buffered += 8;
      while (buffered >= bits) {
        const code = buffer & ((1 << bits) - 1);
        buffer >>>= bits;
        buffered -= bits;
        if (code === clear) {
          size = clear + 2;
          bits = minimum + 1;
          previous = -1;
          continue;
        }
        if (code === end) return pixels;
        let length: number;
        if (code < clear) length = 1;
        else if (code < size && previous !== -1) length = lengths[code]!;
        else if (code === size && previous !== -1) length = lengths[previous]! + 1;
        else throw damaged('a wrong LZW code');
        pixels += length;
        if (pixels > area) throw damaged('an image with more pixels than its size');
        if (previous !== -1 && size < 1 << MAX_CODE_BITS) {
          lengths[size] = (previous < clear ? 1 : lengths[previous]!) + 1;
          size++;
          if (size === 1 << bits && bits < MAX_CODE_BITS) bits++;
        }
        previous = code;
      }
    }
  }
  // Browsers show an image whose codes stop without the end code; so does this.
  if (pixels === 0) throw damaged('an image without pixels');
  return pixels;
}

/** The length of a colour table whose packed field is `packed`, bytes (0 without one). */
function colourTable(packed: number): number {
  return packed & 0x80 ? 3 * (1 << ((packed & 0x07) + 1)) : 0;
}

/** Reads a GIF file; throws an `ImageProblem` when it is not a sound one. */
export function readGif(bytes: Uint8Array): ImageInfo {
  const reader = new ByteReader(bytes);
  const signature = String.fromCharCode(...reader.slice(0, 6));
  if (signature !== 'GIF87a' && signature !== 'GIF89a') throw damaged('no GIF signature');
  const width = reader.u16le(6);
  const height = reader.u16le(8);
  let at = 13 + colourTable(reader.u8(10));
  const durations: number[] = [];
  // The length of each LZW table entry's string; that is all counting needs.
  const lengths = new Uint32Array(1 << MAX_CODE_BITS);
  let delay = 0;
  let loops: number | null = null;
  for (;;) {
    const block = reader.u8(at);
    if (block === TRAILER) break;
    if (block === EXTENSION) {
      const label = reader.u8(at + 1);
      if (label === GRAPHIC_CONTROL && reader.u8(at + 2) === 4) delay = reader.u16le(at + 4) * 10;
      const { data, end } = subBlocks(reader, at + 2);
      const [first, second] = data;
      if (
        label === APPLICATION &&
        first !== undefined &&
        String.fromCharCode(...first) === 'NETSCAPE2.0' &&
        second?.length === 3 &&
        second[0] === 1
      ) {
        loops = second[1]! | (second[2]! << 8);
      }
      at = end;
      continue;
    }
    if (block !== IMAGE) throw damaged('an unknown block');
    // Refused as soon as there are too many, before reading the rest of a file of many frames.
    if (durations.length >= IMAGE_LIMITS.frames) {
      throw new ImageProblem(`The animation has more than ${IMAGE_LIMITS.frames} frames.`);
    }
    // Each image is a rectangle of the logical screen: one outside it would make a decoder
    // draw (and allocate) a larger picture than the file says it is.
    const left = reader.u16le(at + 1);
    const top = reader.u16le(at + 3);
    const imageWidth = reader.u16le(at + 5);
    const imageHeight = reader.u16le(at + 7);
    if (imageWidth === 0 || imageHeight === 0) throw damaged('an image without pixels');
    if (left + imageWidth > width || top + imageHeight > height) {
      throw damaged('an image outside the screen');
    }
    const packed = reader.u8(at + 9);
    at += 10 + colourTable(packed);
    const minimum = reader.u8(at);
    const { data, end } = subBlocks(reader, at + 1);
    lzwPixelCount(data, minimum, imageWidth * imageHeight, lengths);
    durations.push(frameDuration(delay));
    delay = 0;
    at = end;
  }
  if (durations.length === 0) throw damaged('it has no image');
  const animated = durations.length > 1;
  return {
    type: 'gif',
    width,
    height,
    frames: durations.length,
    durations: animated ? durations : [],
    // The loop count is how often the animation plays again after the first time (0: for
    // ever); without one it plays once.
    plays: !animated ? 1 : loops === null ? 1 : loops === 0 ? 0 : loops + 1,
  };
}
