/**
 * How long a Matroska or WebM file plays and how fast its video comes, found without reading all
 * of it: the frame rate from the blocks of the first clusters; the length from `Info` when it
 * declares one. A recording that was interrupted declares none (and has no cues), and then the
 * length is that of the last cluster: found through the cues when the `SeekHead` points to them,
 * else by looking for the start of a cluster in the last bytes of the file. The last cluster may
 * be cut short, and is read as far as it goes.
 */

import { FrameRateCounter } from '../frame-rate.ts';
import type { FrameRateFacts } from '../facts.ts';
import type { VideoReader } from '../reader.ts';
import { walkCluster } from './clusters.ts';
import type { BlockFrame } from './clusters.ts';
import { ID, children, element, uint } from './elements.ts';
import type { MatroskaFile } from './open.ts';
import type { Track } from './tracks.ts';

/** The most video frames sampled for the frame rate, and the most clusters they are taken from. */
const SAMPLE_FRAMES = 2000;
const SAMPLE_CLUSTERS = 64;

/**
 * Frames at the end of a sample that do not make a run of times: the frames of the clusters not
 * read can be earlier than the latest in those that were (reordered frames), so the end of a
 * sample has holes.
 */
const REORDER_TAIL = 16;

/** The bytes at the end of the file searched for the last cluster. */
const TAIL_BYTES = 8 * 1024 * 1024;

/** Thrown from the callback to stop reading a cluster. */
class EnoughFrames extends Error {}

export interface MatroskaScan {
  /** How long the file plays, ms; null when nothing says. */
  durationMs: number | null;
  frames: number | null;
  frameRate: FrameRateFacts | null;
  /** The start of the first video frame, to tell a VP9 profile; null when there is none. */
  firstFrame: Uint8Array | null;
}

/** The ID of a Cluster as bytes. */
const CLUSTER_ID = [0x1f, 0x43, 0xb6, 0x75];

/** Where the cluster named by the cues' last cue point starts; null when the file has none. */
function lastCuedCluster(reader: VideoReader, file: MatroskaFile): number | null {
  let cuesAt: number | null = null;
  for (let at = file.segment.data; at < file.end && cuesAt === null;) {
    const item = element(reader, at, file.end, true);
    if (item.id === ID.cluster || item.cut || item.end === null) break;
    if (item.id === ID.cues) cuesAt = at;
    else if (item.id === ID.seekHead) {
      children(reader, item, (seek) => {
        if (seek.id !== ID.seek) return;
        let id = -1;
        let position = -1;
        children(reader, seek, (field) => {
          if (field.id === ID.seekId) id = uint(reader, field);
          else if (field.id === ID.seekPosition) position = uint(reader, field);
        });
        if (id === ID.cues && position >= 0) cuesAt = file.segment.data + position;
      });
    }
    at = item.end;
  }
  if (cuesAt === null || cuesAt >= file.end) return null;
  const cues = element(reader, cuesAt, file.end, true);
  if (cues.id !== ID.cues || cues.end === null) return null;
  let last = -1;
  for (let at = cues.data; at < cues.end;) {
    const point = element(reader, at, cues.end);
    if (point.end === null) return null;
    if (point.id === ID.cuePoint) {
      children(reader, point, (positions) => {
        if (positions.id !== ID.cueTrackPositions) return;
        children(reader, positions, (field) => {
          if (field.id === ID.cueClusterPosition) last = Math.max(last, uint(reader, field));
        });
      });
    }
    at = point.end;
  }
  return last < 0 ? null : file.segment.data + last;
}

/** Where clusters seem to start in the last bytes of the file, the last first (at most `limit`). */
function clustersInTail(reader: VideoReader, file: MatroskaFile, limit: number): number[] {
  const start = Math.max(file.segment.data, reader.length - TAIL_BYTES);
  const tail = reader.slice(start, reader.length - start);
  const found: number[] = [];
  for (let index = tail.length - CLUSTER_ID.length; index >= 0 && found.length < limit; index--) {
    if (!CLUSTER_ID.every((byte, k) => tail[index + k] === byte)) continue;
    try {
      const item = element(reader, start + index, reader.length, true);
      // A cluster starts with its timestamp (after any void or CRC-32 elements).
      const first = reader.u8(item.data);
      if (item.id === ID.cluster && [0xe7, 0xec, 0xbf].includes(first)) found.push(start + index);
    } catch {
      // Not a cluster: bytes of a frame that look like its id.
    }
  }
  return found;
}

/** The end of the last frame of any track from the cluster at `from` to the end of the file (timestamp units). */
function endFrom(
  reader: VideoReader,
  file: MatroskaFile,
  from: number,
  fallbackStep: number,
): number {
  const steps = new Map<number, number>();
  for (const track of file.tracks) {
    if (track.defaultDuration > 0) steps.set(track.number, track.defaultDuration / file.scale);
  }
  let end = 0;
  const onFrame = (frame: BlockFrame) => {
    const step = frame.duration > 0 ? frame.duration : (steps.get(frame.track) ?? fallbackStep);
    end = Math.max(end, frame.time + step);
  };
  for (let at = from; at < file.end;) {
    const item = element(reader, at, file.end, true);
    if (item.id === ID.cluster) {
      at = walkCluster(reader, item, file.end, { tolerant: true, only: null, steps }, onFrame);
      continue;
    }
    if (item.cut || item.end === null) break;
    at = item.end;
  }
  return end;
}

/** Scans the file `file` of `reader` (see the module's notes); `video` is its video track, if any. */
export function scanMatroska(
  reader: VideoReader,
  file: MatroskaFile,
  video: Track | null,
): MatroskaScan {
  const unitsPerMs = 1e6 / file.scale;
  const times: number[] = [];
  let firstFrame: Uint8Array | null = null;
  let complete = file.firstCluster === null;
  if (video !== null && file.firstCluster !== null) {
    const steps = new Map<number, number>();
    let at = file.firstCluster;
    let clusters = 0;
    complete = true;
    try {
      while (at < file.end) {
        const item = element(reader, at, file.end, true);
        if (item.id === ID.cluster) {
          if (clusters++ >= SAMPLE_CLUSTERS) {
            complete = false;
            break;
          }
          at = walkCluster(
            reader,
            item,
            file.end,
            { tolerant: true, only: video.number, steps },
            (frame) => {
              firstFrame ??= reader.slice(frame.offset, Math.min(frame.size, 16));
              times.push(frame.time);
              if (times.length >= SAMPLE_FRAMES) throw new EnoughFrames();
            },
          );
          continue;
        }
        if (item.cut || item.end === null) break;
        at = item.end;
      }
    } catch (error) {
      if (!(error instanceof EnoughFrames)) throw error;
      complete = false;
    }
  }
  times.sort((a, b) => a - b);
  // Unless the whole file was read, the latest times of the sample may be missing frames.
  const steady =
    complete || times.length <= 2 * REORDER_TAIL ? times.length : times.length - REORDER_TAIL;
  const counter = new FrameRateCounter();
  for (let i = 1; i < steady; i++) counter.add(times[i]! - times[i - 1]!);
  const perSecond = 1e9 / file.scale;
  let frameRate = counter.result(perSecond, 2);
  if (frameRate === null && video !== null && video.defaultDuration > 0) {
    const average = 1e9 / video.defaultDuration;
    frameRate = { average, min: average, max: average, variable: false };
  }
  // The time between frames, to give the last frame a length.
  const step = frameRate === null ? 0 : perSecond / frameRate.average;
  let units: number | null =
    file.declared > 0 && Number.isFinite(file.declared) ? file.declared : null;
  if (units === null && file.firstCluster !== null) {
    // From the last cluster the cues name, else from the last cluster that has a frame in it
    // (a recording cut short can end in a cluster that holds none).
    const cued = lastCuedCluster(reader, file);
    const candidates = [...(cued === null ? [] : [cued]), ...clustersInTail(reader, file, 8)];
    for (const at of candidates) {
      const end = endFrom(reader, file, at, step);
      if (end > 0) {
        units = end;
        break;
      }
    }
  }
  if (units === null && times.length > 0) units = times[times.length - 1]! + step;
  const durationMs = units === null ? null : units / unitsPerMs;
  const frames =
    complete && times.length > 0
      ? times.length
      : frameRate !== null && durationMs !== null
        ? Math.round((durationMs / 1000) * frameRate.average)
        : null;
  return { durationMs, frames, frameRate, firstFrame };
}
