/**
 * The blocks of a Matroska or WebM file's clusters (`SimpleBlock`, or `Block` in a `BlockGroup`,
 * which is a key frame when it has no `ReferenceBlock`) as the frames of the video track. A
 * cluster of unknown size ends at the next element that belongs to the segment. The frames are
 * counted against the frame limit as they are found.
 */

import { damaged } from '../reader.ts';
import type { VideoReader } from '../reader.ts';
import { VIDEO_LIMITS, VideoProblem } from '../video-info.ts';
import { ID, SEGMENT_LEVEL, children, element, uint, vint } from './elements.ts';
import type { Element } from './elements.ts';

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

/** Adds the block at `block` (a `SimpleBlock` or a `Block`) when it is of the video track. */
function addBlock(
  reader: VideoReader,
  block: Element,
  cluster: number,
  video: number,
  frames: Frames,
  key: boolean | null,
  duration: number,
): void {
  const track = vint(reader, block.data, 8);
  if (track.value !== video) return;
  const head = block.data + track.length;
  const relative = (reader.u16(head) << 16) >> 16;
  const flags = reader.u8(head + 2);
  if ((flags & 0x06) !== 0)
    throw new VideoProblem('The video uses laced frames, which are not supported.');
  const data = head + 3;
  if (frames.sizes.length >= VIDEO_LIMITS.frames) {
    throw new VideoProblem(`The video has more than ${VIDEO_LIMITS.frames} frames.`);
  }
  frames.offsets.push(data);
  frames.sizes.push(block.end! - data);
  frames.times.push(cluster + relative);
  frames.keys.push((key ?? (flags & 0x80) !== 0) ? 1 : 0);
  frames.durations.push(duration);
}

/**
 * Reads the cluster `cluster` (of known or unknown size, ending by `limit`) and returns where
 * the next element of the segment starts.
 */
export function readCluster(
  reader: VideoReader,
  cluster: Element,
  limit: number,
  video: number,
  frames: Frames,
): number {
  let timestamp = 0;
  const end = cluster.end ?? limit;
  let at = cluster.data;
  while (at < end) {
    const item = element(reader, at, end);
    if (cluster.end === null && SEGMENT_LEVEL.has(item.id)) return at;
    if (item.end === null) throw damaged('an element of unknown size is where none may be');
    switch (item.id) {
      case ID.timestamp:
        timestamp = uint(reader, item);
        break;
      case ID.simpleBlock:
        addBlock(reader, item, timestamp, video, frames, null, 0);
        break;
      case ID.blockGroup: {
        let block: Element | null = null;
        let referenced = false;
        let duration = 0;
        children(reader, item, (part) => {
          if (part.id === ID.block) block = part;
          else if (part.id === ID.referenceBlock) referenced = true;
          else if (part.id === ID.blockDuration) duration = uint(reader, part);
        });
        if (block !== null)
          addBlock(reader, block, timestamp, video, frames, !referenced, duration);
        break;
      }
    }
    at = item.end;
  }
  return end;
}
