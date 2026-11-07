/**
 * Reading a WebP file's container (https://developers.google.com/speed/webp/docs/riff_container):
 * a RIFF file of form `WEBP` whose chunks are a lossy (`VP8 `) or lossless (`VP8L`) bitstream, or
 * an extended file (`VP8X`, with the canvas size and whether it is animated) whose animation is
 * an `ANIM` chunk (the loop count) and `ANMF` frames (each with its duration and its own
 * bitstream). The bitstreams' headers are checked (the lossy key frame's start code, the
 * lossless signature, sizes within the canvas); the compressed pixels are not decoded.
 */

import { ByteReader, damaged } from './bytes.ts';
import { IMAGE_LIMITS, ImageProblem, frameDuration } from './image-info.ts';
import type { ImageInfo } from './image-info.ts';

interface Chunk {
  readonly type: string;
  readonly at: number;
  readonly size: number;
}

/**
 * A file's chunks beyond its frames, at most: its header, colour layout preset, animation header,
 * metadata and a few unknown ones.
 */
const OTHER_CHUNKS = 16;

/** The chunks from `at` to `end`, each padded to an even length. */
function chunks(reader: ByteReader, at: number, end: number): Chunk[] {
  const list: Chunk[] = [];
  while (at < end) {
    // Refused as soon as there are too many, before listing the rest of a file of many chunks.
    if (list.length >= IMAGE_LIMITS.frames + OTHER_CHUNKS) {
      throw new ImageProblem(`The animation has more than ${IMAGE_LIMITS.frames} frames.`);
    }
    const type = reader.fourCC(at);
    const size = reader.u32le(at + 4);
    if (at + 8 + size > end)
      throw damaged(`the ${type.replace(/[^\x20-\x7e]/g, '?')} chunk is cut short`);
    list.push({ type, at: at + 8, size });
    at += 8 + size + (size & 1);
  }
  return list;
}

/** The size a bitstream chunk (`VP8 ` or `VP8L`) gives; throws when it is neither, or not sound. */
function bitstreamSize(reader: ByteReader, chunk: Chunk): { width: number; height: number } {
  if (chunk.type === 'VP8 ') {
    if (chunk.size < 10) throw damaged('a short lossy bitstream');
    const tag = reader.u24le(chunk.at);
    // A still picture is one key frame (bit 0 clear) with the start code 9D 01 2A.
    if ((tag & 1) !== 0) throw damaged('a lossy bitstream that is not a key frame');
    if (
      reader.u8(chunk.at + 3) !== 0x9d ||
      reader.u8(chunk.at + 4) !== 0x01 ||
      reader.u8(chunk.at + 5) !== 0x2a
    ) {
      throw damaged('a lossy bitstream without its start code');
    }
    return {
      width: reader.u16le(chunk.at + 6) & 0x3fff,
      height: reader.u16le(chunk.at + 8) & 0x3fff,
    };
  }
  if (chunk.type === 'VP8L') {
    if (chunk.size < 5 || reader.u8(chunk.at) !== 0x2f) {
      throw damaged('a lossless bitstream without its signature');
    }
    const bits = reader.u32le(chunk.at + 1);
    if (bits >>> 29 !== 0) throw damaged('an unknown lossless version');
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
  }
  throw damaged('no bitstream');
}

/** The bitstream chunk among `list` (after an optional alpha chunk). */
function bitstreamOf(list: readonly Chunk[]): Chunk {
  const stream = list.find((chunk) => chunk.type === 'VP8 ' || chunk.type === 'VP8L');
  if (stream === undefined) throw damaged('no bitstream');
  return stream;
}

/** Reads a WebP file's container; throws an `ImageProblem` when it is not a sound one. */
export function readWebp(bytes: Uint8Array): ImageInfo {
  const reader = new ByteReader(bytes);
  if (reader.fourCC(0) !== 'RIFF' || reader.fourCC(8) !== 'WEBP') throw damaged('no WebP header');
  const end = 8 + reader.u32le(4);
  reader.need(0, end);
  const list = chunks(reader, 12, end);
  const first = list[0];
  if (first === undefined) throw damaged('no chunks');
  if (first.type !== 'VP8X') {
    const size = bitstreamSize(reader, first);
    return { type: 'webp', ...size, frames: 1, durations: [], plays: 1 };
  }
  if (first.size < 10) throw damaged('a short extended header');
  const animated = (reader.u8(first.at) & 0x02) !== 0;
  const width = reader.u24le(first.at + 4) + 1;
  const height = reader.u24le(first.at + 7) + 1;
  if (!animated) {
    const size = bitstreamSize(reader, bitstreamOf(list));
    if (size.width !== width || size.height !== height) throw damaged('a picture of another size');
    return { type: 'webp', width, height, frames: 1, durations: [], plays: 1 };
  }
  const anim = list.find((chunk) => chunk.type === 'ANIM');
  if (anim === undefined || anim.size < 6) throw damaged('an animation without its header');
  const loops = reader.u16le(anim.at + 4);
  const durations: number[] = [];
  for (const frame of list.filter((chunk) => chunk.type === 'ANMF')) {
    // Refused as soon as there are too many, before reading the rest of a file of many frames.
    if (durations.length >= IMAGE_LIMITS.frames) {
      throw new ImageProblem(`The animation has more than ${IMAGE_LIMITS.frames} frames.`);
    }
    if (frame.size < 16) throw damaged('a short animation frame');
    const x = reader.u24le(frame.at) * 2;
    const y = reader.u24le(frame.at + 3) * 2;
    const frameWidth = reader.u24le(frame.at + 6) + 1;
    const frameHeight = reader.u24le(frame.at + 9) + 1;
    if (x + frameWidth > width || y + frameHeight > height) {
      throw damaged('an animation frame outside the canvas');
    }
    const size = bitstreamSize(
      reader,
      bitstreamOf(chunks(reader, frame.at + 16, frame.at + frame.size)),
    );
    if (size.width !== frameWidth || size.height !== frameHeight) {
      throw damaged('an animation frame of another size');
    }
    durations.push(frameDuration(reader.u24le(frame.at + 12)));
  }
  if (durations.length === 0) throw damaged('an animation without frames');
  const many = durations.length > 1;
  return {
    type: 'webp',
    width,
    height,
    frames: durations.length,
    durations: many ? durations : [],
    // The loop count is how many times the animation plays (0: for ever).
    plays: many ? loops : 1,
  };
}
