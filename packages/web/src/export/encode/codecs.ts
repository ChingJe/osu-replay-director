/**
 * The WebCodecs configurations of the built-in encoder. Chromium (Electron) encodes H.264 and
 * AV1 video and Opus audio; it cannot encode AAC, so the built-in encoder always writes Opus.
 *
 * - H.264: High profile, `avc1.64` + the level for the size and frame rate (the lowest level of
 *   H.264's table whose macroblock rate and frame size fit: 4.2 for 1080p60, 5.1 for 1440p60,
 *   5.2 for 2160p60, 6.2 above), `avc: { format: 'avc' }`.
 * - AV1: Main profile, 8 bits, `av01.0.<level>M.08` with the lowest level of AV1's table whose
 *   picture size and display rate fit (4.1 for 1080p60, 5.1 for 2160p60).
 * - Both: `bitrateMode: 'variable'`, `bitrate: videoBitrate(…)`, `latencyMode: 'quality'`,
 *   `framerate: fps`, `hardwareAcceleration: 'no-preference'`; a keyframe every 2 seconds.
 * - Opus: 48 kHz stereo at `OPUS_BITRATE`, 20 ms frames.
 *
 * A configuration `VideoEncoder.isConfigSupported` refuses fails the job with
 * ENCODER_UNAVAILABLE before anything is rendered.
 */

import type { VideoSettings } from '@ord/core';

/** The codec string of the video, e.g. `avc1.64002a` or `av01.0.09M.08`. */
export function videoCodecString(video: VideoSettings): string {
  void video;
  throw new Error('not implemented');
}

/** The full `VideoEncoderConfig` of the built-in encoder (its encoder must be `webcodecs`). */
export function videoEncoderConfig(video: VideoSettings): VideoEncoderConfig {
  void video;
  throw new Error('not implemented');
}

/** The `AudioEncoderConfig` of the built-in encoder (Opus). */
export function audioEncoderConfig(): AudioEncoderConfig {
  throw new Error('not implemented');
}
