/**
 * The blocks of a Matroska or WebM file's clusters (`SimpleBlock`, or `Block` in a `BlockGroup`,
 * which is a key frame when it has no `ReferenceBlock`) as frames of their tracks. Sound blocks
 * may be laced (RFC 9559 section 10.3: several frames in one block, with Xiph, EBML or fixed-size
 * lacing); each frame is given on its own. A cluster of unknown size ends at the next element
 * that belongs to the segment.
 *
 * A file whose recording was interrupted ends in the middle of a cluster: with `tolerant`, the
 * frames before the first block that is not wholly in the file are kept.
 */

import { CutShortProblem, damaged } from '../reader.ts';
import type { VideoReader } from '../reader.ts';
import { MEDIA_LIMITS } from '../limits.ts';
import { VideoProblem } from '../video-info.ts';
import { ID, SEGMENT_LEVEL, children, element, sint, uint, vint } from './elements.ts';
import type { Element } from './elements.ts';

/** One frame of a track, as the cluster holds it. */
export interface BlockFrame {
  track: number;
  /** In the segment's timestamp units: the cluster's plus the block's. */
  time: number;
  /** Where its bytes are in the file. */
  offset: number;
  size: number;
  key: boolean;
  /** The duration the block gives (timestamp units), 0 for none. */
  duration: number;
  /** The nanoseconds the block's `DiscardPadding` says to cut off the end of its sound, 0 for none. */
  discard: number;
  /** Whether it was one of several frames in a laced block. */
  laced: boolean;
}

export interface ClusterOptions {
  tolerant: boolean;
  /** Only the frames of this track are wanted (the other blocks are passed over unread); null for all. */
  only: number | null;
  /**
   * The time between the frames of a laced block, by track number (timestamp units): the
   * track's default duration. Frames of a track not listed share the block's time.
   */
  steps: ReadonlyMap<number, number>;
}

/** The lacing bits of a block's flags. */
const LACING = 0x06;
const XIPH = 0x02;
const FIXED = 0x04;

/**
 * The sizes of the frames laced in the block data from `at` to `end` by `mode` (the lacing bits
 * of the flags), and where the first frame starts.
 */
export function laceSizes(
  reader: VideoReader,
  at: number,
  end: number,
  mode: number,
): { sizes: number[]; start: number } {
  const count = reader.u8(at) + 1;
  let cursor = at + 1;
  if (mode === FIXED) {
    const total = end - cursor;
    if (total % count !== 0) throw damaged('a laced block does not divide into its frames');
    return { sizes: Array.from({ length: count }, () => total / count), start: cursor };
  }
  const sizes: number[] = [];
  for (let i = 0; i < count - 1; i++) {
    if (mode === XIPH) {
      let size = 0;
      let byte: number;
      do {
        byte = reader.u8(cursor++);
        size += byte;
      } while (byte === 255);
      sizes.push(size);
    } else if (i === 0) {
      const first = vint(reader, cursor, 8);
      cursor += first.length;
      sizes.push(first.value);
    } else {
      // The next sizes are signed differences from the one before.
      const delta = vint(reader, cursor, 8);
      cursor += delta.length;
      sizes.push(sizes[i - 1]! + delta.value - (2 ** (7 * delta.length - 1) - 1));
    }
  }
  if (sizes.some((size) => size < 0)) throw damaged('a laced block has a negative frame');
  const last = end - cursor - sizes.reduce((sum, size) => sum + size, 0);
  if (last < 0) throw damaged('a laced block does not fit');
  sizes.push(last);
  return { sizes, start: cursor };
}

/** Gives the frames of the block `block` (a `SimpleBlock` or a `Block`) to `onFrame`. */
function blockFrames(
  reader: VideoReader,
  block: Element,
  cluster: number,
  key: boolean | null,
  duration: number,
  discard: number,
  options: ClusterOptions,
  onFrame: (frame: BlockFrame) => void,
): void {
  const track = vint(reader, block.data, 8);
  if (options.only !== null && track.value !== options.only) return;
  const head = block.data + track.length;
  const relative = (reader.u16(head) << 16) >> 16;
  const flags = reader.u8(head + 2);
  const time = cluster + relative;
  const isKey = key ?? (flags & 0x80) !== 0;
  const lacing = flags & LACING;
  if (lacing === 0) {
    const data = head + 3;
    onFrame({
      track: track.value,
      time,
      offset: data,
      size: block.end! - data,
      key: isKey,
      duration,
      discard,
      laced: false,
    });
    return;
  }
  const { sizes, start } = laceSizes(reader, head + 3, block.end!, lacing);
  const step = options.steps.get(track.value) ?? 0;
  let offset = start;
  for (const [index, size] of sizes.entries()) {
    // Sound frames are all sync samples.
    onFrame({
      track: track.value,
      time: time + index * step,
      offset,
      size,
      key: true,
      duration: step,
      discard: 0,
      laced: true,
    });
    offset += size;
  }
}

/**
 * Reads the cluster `cluster` (of known or unknown size, ending by `limit`), calling `onFrame`
 * with every frame of every track in the order of the file, and returns where the next element of
 * the segment starts.
 */
export function walkCluster(
  reader: VideoReader,
  cluster: Element,
  limit: number,
  options: ClusterOptions,
  onFrame: (frame: BlockFrame) => void,
): number {
  let timestamp = 0;
  const end = cluster.end ?? limit;
  let at = cluster.data;
  try {
    while (at < end) {
      const item = element(reader, at, end, options.tolerant);
      if (cluster.end === null && SEGMENT_LEVEL.has(item.id)) return at;
      if (item.end === null) throw damaged('an element of unknown size is where none may be');
      if (item.cut) return end;
      switch (item.id) {
        case ID.timestamp:
          timestamp = uint(reader, item);
          break;
        case ID.simpleBlock:
          blockFrames(reader, item, timestamp, null, 0, 0, options, onFrame);
          break;
        case ID.blockGroup: {
          let block: Element | null = null;
          let referenced = false;
          let duration = 0;
          let discard = 0;
          children(reader, item, (part) => {
            if (part.id === ID.block) block = part;
            else if (part.id === ID.referenceBlock) referenced = true;
            else if (part.id === ID.blockDuration) duration = uint(reader, part);
            else if (part.id === ID.discardPadding) discard = Math.max(0, sint(reader, part));
          });
          if (block !== null)
            blockFrames(reader, block, timestamp, !referenced, duration, discard, options, onFrame);
          break;
        }
      }
      at = item.end;
    }
  } catch (error) {
    // The last cluster of a file cut short stops at the first block that is not all there.
    if (options.tolerant && error instanceof CutShortProblem) return end;
    throw error;
  }
  return end;
}

/** The video frames found so far, in the file's (decode) order. */
export interface Frames {
  offsets: number[];
  sizes: number[];
  /** In the segment's timestamp units. */
  times: number[];
  keys: number[];
  /** Block durations given (timestamp units), 0 for none. */
  durations: number[];
}

/** A function that adds the frames of the track `video` to `frames`, for `walkCluster`. */
export function collectVideo(
  video: number,
  frames: Frames,
  limit: number = MEDIA_LIMITS.frames,
): (frame: BlockFrame) => void {
  return (frame) => {
    if (frame.track !== video) return;
    if (frame.laced)
      throw new VideoProblem('The video uses laced frames, which are not supported.');
    if (frames.sizes.length >= limit) {
      throw new VideoProblem(`The video has more than ${limit} frames.`);
    }
    frames.offsets.push(frame.offset);
    frames.sizes.push(frame.size);
    frames.times.push(frame.time);
    frames.keys.push(frame.key ? 1 : 0);
    frames.durations.push(frame.duration);
  };
}
