/**
 * The video track of a container reader's answer (`DemuxedVideo`) as the records of a media
 * index: checked and ordered as `readVideo` does (every frame inside the file, the first a key
 * frame), with what a decoder needs besides the frames' places: the frames it can start from, how
 * many frames an H.264 decoder holds back, and how the file turns the picture.
 */

import type { Orientation } from '../facts.ts';
import { decodeStartsFrom } from '../h264.ts';
import { reorderDepthOf } from '../h264-reorder.ts';
import { swapsSides } from '../orientation.ts';
import type { VideoReader } from '../reader.ts';
import { finishTrack } from '../track.ts';
import type { DemuxedVideo } from '../track.ts';
import { VideoProblem } from '../video-info.ts';
import type { VideoTrack } from '../video-info.ts';
import { toBase64 } from './base64.ts';
import { FLAG_KEY, FLAG_START } from './format.ts';
import type { IndexSource } from './file.ts';

/** The most bytes of a key frame read to tell whether a decoder can start from it. */
const START_PROBE_BYTES = 256 * 1024;

/** The frames of `demuxed`, a video track of the file `reader` reads, checked and in presentation order. */
export function finishedVideo(demuxed: DemuxedVideo, reader: VideoReader): VideoTrack {
  return finishTrack(demuxed, reader.length, { frames: reader.maxFrames, limits: false });
}

/** The index's video track for `track` (see {@link finishedVideo}), of the file `reader` reads, turned by `orientation`. */
export function videoSource(
  track: VideoTrack,
  orientation: Orientation,
  reader: VideoReader,
): NonNullable<IndexSource['video']> {
  // A video with no frame (a recording cut before its first one) has nothing to show.
  if (track.info.frames < 1) throw new VideoProblem('The video has no frames.');
  if (track.info.width < 1 || track.info.height < 1) {
    throw new VideoProblem('The video has no pixels.');
  }
  const starts = decodeStartsFrom(track, (at, size) =>
    reader.slice(at, Math.min(size, START_PROBE_BYTES)),
  );
  const flags = new Uint8Array(track.sizes.length);
  for (let i = 0; i < flags.length; i++) {
    flags[i] = (track.keys[i] === 1 ? FLAG_KEY : 0) | (starts[i] === 1 ? FLAG_START : 0);
  }
  const { info } = track;
  const turned = swapsSides(orientation);
  return {
    codec: info.codec,
    codecString: info.codecString,
    description: track.description === null ? null : toBase64(track.description),
    reorderDepth: info.codec === 'h264' ? reorderDepthOf(track.order) : 0,
    codedWidth: info.width,
    codedHeight: info.height,
    width: turned ? info.height : info.width,
    height: turned ? info.width : info.height,
    orientation,
    durationUs: track.durationUs,
    table: { offsets: track.offsets, sizes: track.sizes, times: track.times, flags },
  };
}
