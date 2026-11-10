/**
 * The boxes of an ISO base media file (ISO/IEC 14496-12: MP4, QuickTime MOV, M4A): walking a list
 * of boxes, and reading the tables inside them. Every table's length is checked against its box
 * before it is read, and each table is read in one part and parsed in memory, so that reading one
 * never moves the reader's window back and forth between tables far apart in the file.
 */

import { VIDEO_LIMITS } from '../video-info.ts';
import { damaged } from '../reader.ts';
import type { VideoReader } from '../reader.ts';

export interface Box {
  type: string;
  /** Where the box starts (its size field). */
  start: number;
  /** Set when the box runs past what holds it and was taken as far as that (only when asked to). */
  cut?: true;
  /** Its contents. */
  body: number;
  end: number;
}

/**
 * The boxes from `start` to `end`. With `clamp`, the last box may run past `end` (a file cut
 * short) and is taken as far as `end`.
 */
export function boxes(reader: VideoReader, start: number, end: number, clamp = false): Box[] {
  const found: Box[] = [];
  let at = start;
  while (at < end) {
    reader.part();
    if (end - at < 8) {
      if (clamp) break;
      throw damaged('a box is cut short');
    }
    let size = reader.u32(at);
    const type = reader.fourCC(at + 4);
    let body = at + 8;
    if (size === 1) {
      size = reader.u64(at + 8);
      body = at + 16;
    } else if (size === 0) {
      size = end - at;
    }
    if (size < body - at) throw damaged(`the box ${JSON.stringify(type)} does not fit`);
    if (at + size > end) {
      if (!clamp) throw damaged(`the box ${JSON.stringify(type)} does not fit`);
      size = end - at;
      if (size < body - at) break;
      found.push({ type, start: at, body, end: at + size, cut: true });
      break;
    }
    found.push({ type, start: at, body, end: at + size });
    at += size;
  }
  return found;
}

export function child(reader: VideoReader, parent: Box, type: string): Box | null {
  return boxes(reader, parent.body, parent.end).find((box) => box.type === type) ?? null;
}

export function required(reader: VideoReader, parent: Box, type: string): Box {
  const box = child(reader, parent, type);
  if (box === null) throw damaged(`it has no ${type} box`);
  return box;
}

/**
 * Throws unless `count` entries of `size` bytes from `at` fit in `box`, and there are no more
 * entries than the frame limit (every entry of a table stands for at least one sample).
 */
function entriesFit(box: Box, at: number, count: number, size: number): void {
  if (count * size > box.end - at) throw damaged(`the ${box.type} table does not fit its box`);
  if (count > VIDEO_LIMITS.frames) throw damaged(`the ${box.type} table is too long`);
}

/** The first `bytes` of `box`'s contents (a table's header), which must hold them. */
export function head(reader: VideoReader, box: Box, bytes: number): DataView {
  if (box.end - box.body < bytes) throw damaged(`the ${box.type} box is too short`);
  return view(reader.slice(box.body, bytes));
}

/**
 * The `count` entries of `size` bytes from `at` of `box` (see {@link entriesFit}), read at once:
 * a table is parsed in memory, so that reading one never moves the reader's window back and forth
 * between tables far apart in the file.
 */
export function entries(
  reader: VideoReader,
  box: Box,
  at: number,
  count: number,
  size: number,
): DataView {
  entriesFit(box, at, count, size);
  return view(reader.slice(at, count * size));
}

function view(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

/** A 64-bit number of `table` at `at`; throws beyond what a double holds exactly. */
export function u64(table: DataView, at: number): number {
  const value = table.getBigUint64(at);
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw damaged('a number too large');
  return Number(value);
}
