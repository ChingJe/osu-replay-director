/**
 * The video track of a Matroska or WebM file (RFC 9559, with WebM's codecs), read from its EBML
 * elements: the header, `Info` and `Tracks` (see `openMatroska`) and every `Cluster`'s blocks.
 * The Cues are not needed: the clusters are read in order.
 *
 * The video elements of the application take VP8, VP9 and AV1 and refuse a track whose frames
 * are compressed or encrypted (`ContentEncodings`) and laced video blocks; the extended reader
 * also takes H.264 and a file whose last cluster is cut short.
 */

import { damaged } from '../reader.ts';
import type { VideoReader } from '../reader.ts';
import type { DemuxedVideo } from '../track.ts';
import { VideoProblem } from '../video-info.ts';
import { collectVideo, walkCluster } from './clusters.ts';
import type { Frames } from './clusters.ts';
import { ID, element } from './elements.ts';
import { openMatroska, readInfo } from './open.ts';
import type { MatroskaFile } from './open.ts';
import { videoCodec } from './tracks.ts';
import type { Track } from './tracks.ts';

/** The bytes of a VP9 frame its header is read from. */
const FRAME_HEADER_BYTES = 16;

/**
 * The video track of the Matroska or WebM file of `reader` (see the module's notes). `extended`
 * also reads what the application's video elements do not take yet: H.264, laced sound blocks
 * and a file cut short.
 * @internal Only `readVideo` (the reference the media index is compared with) calls it.
 */
export function readMatroska(reader: VideoReader, extended = false): DemuxedVideo {
  const file = openMatroska(reader, extended);
  const video = file.tracks.find((track) => track.type === 1) ?? null;
  const audio = file.tracks.find((track) => track.type === 2) ?? null;
  if (file.tracksRead && video === null) throw new VideoProblem('The file has no video track.');
  if (video?.encoded) {
    throw new VideoProblem(
      'The video is compressed or encrypted inside its file, which is not supported.',
    );
  }
  if (file.firstCluster !== null && !file.tracksRead) {
    throw damaged('its frames come before its tracks');
  }
  const frames: Frames = { offsets: [], sizes: [], times: [], keys: [], durations: [] };
  // The time between the frames of a laced block is the track's default duration.
  const steps = new Map<number, number>();
  for (const track of file.tracks) {
    if (track.type === 2 && track.defaultDuration > 0) {
      steps.set(track.number, track.defaultDuration / file.scale);
    }
  }
  const { end } = file;
  for (let at = file.firstCluster ?? end; at < end;) {
    const item = element(reader, at, end, extended);
    if (item.id === ID.cluster) {
      const options = { tolerant: extended, only: extended ? null : video!.number, steps };
      at = walkCluster(
        reader,
        item,
        end,
        options,
        collectVideo(video!.number, frames, reader.maxFrames),
      );
      continue;
    }
    if (item.cut) break;
    if (item.end === null) throw damaged('an element of unknown size is where none may be');
    if (item.id === ID.info) readInfo(reader, item, file);
    at = item.end;
  }
  if (video === null) throw new VideoProblem('The file has no video track.');
  return demuxedVideo(reader, file, video, frames, audio, extended);
}

/** The video track `track` of the file with the frames `frames` its clusters held, and the codec of its first sound track `audio`. */
export function demuxedVideo(
  reader: VideoReader,
  file: MatroskaFile,
  track: Track,
  frames: Frames,
  audio: Track | null,
  extended: boolean,
): DemuxedVideo {
  const scale = file.scale;
  const declared = file.declared;
  if (scale <= 0) throw damaged('it has no timestamp scale');
  const count = frames.sizes.length;
  const first =
    count > 0
      ? reader.slice(frames.offsets[0]!, Math.min(frames.sizes[0]!, FRAME_HEADER_BYTES))
      : null;
  const toUs = scale / 1000;
  const times = Float64Array.from(frames.times, (time) => Math.round(time * toUs));
  // Where the last frame ends: its own duration, the track's, or the step before it.
  let endUs = 0;
  if (count > 0) {
    const sorted = [...times].sort((a, b) => a - b);
    const last = sorted[count - 1]!;
    const step = count > 1 ? last - sorted[count - 2]! : 0;
    const lastIndex = times.indexOf(last);
    const own = frames.durations[lastIndex]! * toUs;
    endUs =
      last +
      (own > 0
        ? Math.round(own)
        : track.defaultDuration > 0
          ? Math.round(track.defaultDuration / 1000)
          : step);
  }
  const declaredUs = Number.isFinite(declared) && declared > 0 ? Math.round(declared * toUs) : 0;
  return {
    type: 'webm',
    ...videoCodec(track, first, extended),
    width: track.width,
    height: track.height,
    audio: audio === null ? null : audio.codecId || 'unknown',
    offsets: Float64Array.from(frames.offsets),
    sizes: Uint32Array.from(frames.sizes),
    times,
    keys: Uint8Array.from(frames.keys),
    durationUs: Math.max(endUs, declaredUs),
  };
}
