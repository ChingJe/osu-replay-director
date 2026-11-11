/**
 * Videos the user adds to a video (the video element): which kinds are taken, how large they may
 * be, what reading one tells about it, and which of its frames shows when. A video is read by the
 * structure of its file alone (see `readVideo`): its container (MP4 or WebM) is unpacked by our
 * own reader, which finds the one video track, its codec and the place, time and kind of every
 * frame; the frames themselves are decoded by the browser (WebCodecs) from those places, so that
 * the frame shown at a time is always the same one.
 */

/** The kinds of video taken. */
export const VIDEO_TYPES = ['mp4', 'webm'] as const;
export type VideoType = (typeof VIDEO_TYPES)[number];

/** The video codecs taken (in MP4: H.264, VP9, AV1; in WebM: VP8, VP9, AV1). */
export type VideoCodec = 'h264' | 'vp8' | 'vp9' | 'av1';

/**
 * The largest video taken: a file of 300 MB, 3,840 pixels a side, 10 minutes long, and 150,000
 * frames (10 minutes at 240 frames a second), which bounds the tables kept of it. Reading a file
 * visits at most `parts` boxes or elements of its container, so that a file made of countless
 * tiny parts is refused quickly.
 */
export const VIDEO_LIMITS = Object.freeze({
  bytes: 300 * 1024 * 1024,
  side: 3840,
  durationMs: 10 * 60 * 1000,
  frames: 150_000,
  parts: 1_000_000,
});

/** What reading a video told about it (plain data). */
export interface VideoInfo {
  type: VideoType;
  codec: VideoCodec;
  /** The codec as WebCodecs names it (e.g. `avc1.64001f`, `vp09.00.10.08`, `av01.0.04M.08`). */
  codecString: string;
  /** The size of its frames, pixels. */
  width: number;
  height: number;
  /** How long it plays, ms: until the last frame's presentation ends. */
  durationMs: number;
  frames: number;
  keyFrames: number;
  /** The codec of its first sound track (as its container names it); null when it has none. */
  audio: string | null;
}

/**
 * The video track of a file as the decoder is given it. Samples are in decode order (the order
 * of the file): where each is (`offsets`, `sizes`, bytes of the file), its presentation time
 * (`times`, µs from the start of the video) and whether it is a key frame. `order` lists the
 * samples by presentation time (indexes into the arrays above), `presented` the times in that
 * order.
 */
export interface VideoTrack {
  info: VideoInfo;
  /** The codec's configuration record (`avcC`, `av1C`), as WebCodecs' `description`; null for none. */
  description: Uint8Array | null;
  offsets: Float64Array;
  sizes: Uint32Array;
  times: Float64Array;
  keys: Uint8Array;
  order: Uint32Array;
  presented: Float64Array;
  /** How long the video plays, µs. */
  durationUs: number;
}

/** A video is refused for `problem` (a sentence for the user). */
export class VideoProblem extends Error {}

/** Throws a {@link VideoProblem} unless `info` is within {@link VIDEO_LIMITS}. */
export function checkVideoLimits(info: Readonly<VideoInfo>): void {
  const { side, durationMs, frames } = VIDEO_LIMITS;
  if (info.width < 1 || info.height < 1) throw new VideoProblem('The video has no pixels.');
  if (info.width > side || info.height > side) {
    throw new VideoProblem(`The video is larger than ${side} pixels a side.`);
  }
  if (info.frames < 1) throw new VideoProblem('The video has no frames.');
  if (info.frames > frames) throw new VideoProblem(`The video has more than ${frames} frames.`);
  if (!(info.durationMs <= durationMs)) {
    throw new VideoProblem(`The video is longer than ${durationMs / 60_000} minutes.`);
  }
}

/** Times a frame may start late by and still count as at a time, µs (rounding of ms times). */
export const TIME_SLACK_US = 0.5;

/**
 * The frame (index in presentation order) a video shows `time` ms after its element began: the
 * last frame whose presentation time is at or before that time. Looping, the time wraps by the
 * video's duration; not looping, the last frame stays after the end. Before the start, the frame
 * of the start; before the first frame's time, the first frame. A pure function of the time, so that an export shows
 * the same frame however it got there.
 * @internal The reference the media index's lookup of a frame must equal (tests compare them); the page uses the index.
 */
export function videoFrameAt(
  presented: ArrayLike<number>,
  durationUs: number,
  loop: boolean,
  time: number,
): number {
  const count = presented.length;
  if (count === 0) return 0;
  // Before the start, the time of the start (frames trimmed by an edit list come before it).
  let at = time > 0 ? time * 1000 : 0;
  if (loop && durationUs > 0 && at >= durationUs) at %= durationUs;
  at += TIME_SLACK_US;
  // The last frame at or before `at`.
  let low = 0;
  let high = count - 1;
  if (presented[0]! > at) return 0;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (presented[middle]! <= at) low = middle;
    else high = middle - 1;
  }
  return low;
}
