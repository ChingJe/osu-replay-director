/**
 * What a video file is, read from its bytes alone: its kind by its first bytes (never by its
 * name), then its container by our own reader of that kind (`mp4.ts`, `webm.ts`), then the
 * limits. Only MP4 (H.264, VP9, AV1) and WebM (VP8, VP9, AV1) are taken.
 */

import { assetTypeOfBytes } from '../asset-magic.ts';
import { checkMp4Start, readMp4 } from './mp4/read.ts';
import { VideoReader } from './reader.ts';
import type { VideoBytes } from './reader.ts';
import { finishTrack } from './track.ts';
import { MEDIA_LIMITS } from './limits.ts';
import { VideoProblem } from './video-info.ts';
import type { VideoTrack } from './video-info.ts';
import { readMatroska } from './matroska/read.ts';

/**
 * Reads the video `file` (its bytes, or a source of them): throws a `VideoProblem` (a sentence
 * for the user) when they are not a video taken, are damaged, or are beyond `MEDIA_LIMITS`.
 * Bounded in time and memory by the size of the file and the limits, whatever the file claims.
 * `limits` are the most frames and parts of the container it reads (the media limits).
 */
export function readVideo(
  file: Uint8Array | VideoBytes,
  limits: { frames: number; parts: number } = MEDIA_LIMITS,
): VideoTrack {
  const reader = new VideoReader(file, limits.parts, limits.frames);
  const head = reader.slice(0, Math.min(12, reader.length));
  switch (assetTypeOfBytes(head)) {
    case 'mp4': {
      const track = finishTrack(readMp4(reader), reader.length, {
        frames: limits.frames,
        limits: true,
      });
      checkMp4Start(reader, track);
      return track;
    }
    case 'webm':
      return finishTrack(readMatroska(reader), reader.length, {
        frames: limits.frames,
        limits: true,
      });
    default:
      throw new VideoProblem('The file is not an MP4 or WebM video.');
  }
}
