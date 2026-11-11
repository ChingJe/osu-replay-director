/**
 * What a container reader gives (`DemuxedVideo`: the video track's codec, size and samples in
 * decode order) made into a {@link VideoTrack}: checked (every sample inside the file, the first
 * a key frame, the limits) and sorted by presentation time.
 */

import { MEDIA_LIMITS } from './limits.ts';
import { VideoProblem, checkVideoLimits } from './video-info.ts';
import type { VideoCodec, VideoTrack, VideoType } from './video-info.ts';

/** A video track as a container reader found it. */
export interface DemuxedVideo {
  type: VideoType;
  codec: VideoCodec;
  codecString: string;
  description: Uint8Array | null;
  width: number;
  height: number;
  audio: string | null;
  offsets: Float64Array;
  sizes: Uint32Array;
  /** Presentation times, µs. */
  times: Float64Array;
  keys: Uint8Array;
  /** Where the last frame's presentation ends, µs. */
  durationUs: number;
}

/** How `finishTrack` checks: the most frames, and whether the limits of the video elements apply. */
interface FinishOptions {
  frames: number;
  limits: boolean;
}

/** `video` checked and sorted (see the module's notes); throws a `VideoProblem`. */
export function finishTrack(
  video: DemuxedVideo,
  fileLength: number,
  options: FinishOptions = { frames: MEDIA_LIMITS.frames, limits: true },
): VideoTrack {
  const { offsets, sizes, times, keys } = video;
  const count = sizes.length;
  if (count > options.frames) {
    throw new VideoProblem(`The video has more than ${options.frames} frames.`);
  }
  let keyFrames = 0;
  for (let i = 0; i < count; i++) {
    if (!(sizes[i]! > 0 && offsets[i]! >= 0 && offsets[i]! + sizes[i]! <= fileLength)) {
      throw new VideoProblem('The video file is damaged (a frame is outside the file).');
    }
    if (!Number.isFinite(times[i]!)) {
      throw new VideoProblem('The video file is damaged (a frame has no time).');
    }
    keyFrames += keys[i]!;
  }
  if (count > 0 && keys[0] !== 1) {
    throw new VideoProblem('The video file is damaged (it does not start with a key frame).');
  }
  const order = Uint32Array.from({ length: count }, (_, index) => index).sort(
    (a, b) => times[a]! - times[b]! || a - b,
  );
  const presented = Float64Array.from(order, (index) => times[index]!);
  const durationUs = Math.max(video.durationUs, count > 0 ? presented[count - 1]! : 0);
  const track: VideoTrack = {
    info: {
      type: video.type,
      codec: video.codec,
      codecString: video.codecString,
      width: video.width,
      height: video.height,
      durationMs: durationUs / 1000,
      frames: count,
      keyFrames,
      audio: video.audio,
    },
    description: video.description,
    offsets,
    sizes,
    times,
    keys,
    order,
    presented,
    durationUs,
  };
  if (options.limits) checkVideoLimits(track.info);
  return track;
}
