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
import { EXPORT_AUDIO_CHANNELS, EXPORT_SAMPLE_RATE, OPUS_BITRATE, videoBitrate } from '@ord/core';

/**
 * H.264's levels (Table A-1 of the standard): the most macroblocks per second and per frame.
 * The level is written as ten times its number (4.2 → 42).
 */
const H264_LEVELS: readonly {
  level: number;
  macroblocksPerSecond: number;
  frameMacroblocks: number;
}[] = [
  { level: 10, macroblocksPerSecond: 1_485, frameMacroblocks: 99 },
  { level: 11, macroblocksPerSecond: 3_000, frameMacroblocks: 396 },
  { level: 12, macroblocksPerSecond: 6_000, frameMacroblocks: 396 },
  { level: 13, macroblocksPerSecond: 11_880, frameMacroblocks: 396 },
  { level: 20, macroblocksPerSecond: 11_880, frameMacroblocks: 396 },
  { level: 21, macroblocksPerSecond: 19_800, frameMacroblocks: 792 },
  { level: 22, macroblocksPerSecond: 20_250, frameMacroblocks: 1_620 },
  { level: 30, macroblocksPerSecond: 40_500, frameMacroblocks: 1_620 },
  { level: 31, macroblocksPerSecond: 108_000, frameMacroblocks: 3_600 },
  { level: 32, macroblocksPerSecond: 216_000, frameMacroblocks: 5_120 },
  { level: 40, macroblocksPerSecond: 245_760, frameMacroblocks: 8_192 },
  { level: 41, macroblocksPerSecond: 245_760, frameMacroblocks: 8_192 },
  { level: 42, macroblocksPerSecond: 522_240, frameMacroblocks: 8_704 },
  { level: 50, macroblocksPerSecond: 589_824, frameMacroblocks: 22_080 },
  { level: 51, macroblocksPerSecond: 983_040, frameMacroblocks: 36_864 },
  { level: 52, macroblocksPerSecond: 2_073_600, frameMacroblocks: 36_864 },
  { level: 60, macroblocksPerSecond: 4_177_920, frameMacroblocks: 139_264 },
  { level: 61, macroblocksPerSecond: 8_355_840, frameMacroblocks: 139_264 },
  { level: 62, macroblocksPerSecond: 16_711_680, frameMacroblocks: 139_264 },
];

/**
 * AV1's levels (Annex A of the specification): the largest picture (samples, width, height)
 * and the most samples shown per second. `index` is the `seq_level_idx` of the codec string
 * (level X.Y is (X − 2) × 4 + Y).
 */
const AV1_LEVELS: readonly {
  index: number;
  pictureSize: number;
  width: number;
  height: number;
  displayRate: number;
}[] = [
  { index: 0, pictureSize: 147_456, width: 2_048, height: 1_152, displayRate: 4_423_680 },
  { index: 1, pictureSize: 278_784, width: 2_816, height: 1_584, displayRate: 8_363_520 },
  { index: 4, pictureSize: 665_856, width: 4_352, height: 2_448, displayRate: 19_975_680 },
  { index: 5, pictureSize: 1_065_024, width: 5_504, height: 3_096, displayRate: 31_950_720 },
  { index: 8, pictureSize: 2_359_296, width: 6_144, height: 3_456, displayRate: 70_778_880 },
  { index: 9, pictureSize: 2_359_296, width: 6_144, height: 3_456, displayRate: 141_557_760 },
  { index: 12, pictureSize: 8_912_896, width: 8_192, height: 4_352, displayRate: 267_386_880 },
  { index: 13, pictureSize: 8_912_896, width: 8_192, height: 4_352, displayRate: 534_773_760 },
  { index: 14, pictureSize: 8_912_896, width: 8_192, height: 4_352, displayRate: 1_069_547_520 },
  { index: 16, pictureSize: 35_651_584, width: 16_384, height: 8_704, displayRate: 1_069_547_520 },
  { index: 17, pictureSize: 35_651_584, width: 16_384, height: 8_704, displayRate: 2_139_095_040 },
  { index: 18, pictureSize: 35_651_584, width: 16_384, height: 8_704, displayRate: 4_278_190_080 },
];

/** The H.264 level (times ten) for a size and frame rate; the highest level when none fits. */
function h264Level(width: number, height: number, fps: number): number {
  const frameMacroblocks = Math.ceil(width / 16) * Math.ceil(height / 16);
  const fits = H264_LEVELS.find(
    (entry) =>
      entry.frameMacroblocks >= frameMacroblocks &&
      entry.macroblocksPerSecond >= frameMacroblocks * fps,
  );
  return fits?.level ?? 62;
}

/** AV1's `seq_level_idx` for a size and frame rate; the highest level when none fits. */
function av1LevelIndex(width: number, height: number, fps: number): number {
  const pictureSize = width * height;
  const fits = AV1_LEVELS.find(
    (entry) =>
      entry.pictureSize >= pictureSize &&
      entry.width >= width &&
      entry.height >= height &&
      entry.displayRate >= pictureSize * fps,
  );
  return fits?.index ?? 18;
}

/** The codec string of the video, e.g. `avc1.64002a` or `av01.0.09M.08`. */
export function videoCodecString(video: VideoSettings): string {
  if (video.encoder.kind !== 'webcodecs') {
    throw new Error('The video is not encoded by the built-in encoder.');
  }
  const { width, height, fps } = video;
  if (video.encoder.codec === 'h264') {
    const level = h264Level(width, height, fps).toString(16).padStart(2, '0');
    // profile_idc 100 (High), no constraint flags, the level.
    return `avc1.6400${level}`;
  }
  const index = String(av1LevelIndex(width, height, fps)).padStart(2, '0');
  return `av01.0.${index}M.08`;
}

/** The full `VideoEncoderConfig` of the built-in encoder (its encoder must be `webcodecs`). */
export function videoEncoderConfig(video: VideoSettings): VideoEncoderConfig {
  const config: VideoEncoderConfig = {
    codec: videoCodecString(video),
    width: video.width,
    height: video.height,
    bitrate: videoBitrate(video.quality, video.width, video.height, video.fps),
    bitrateMode: 'variable',
    latencyMode: 'quality',
    framerate: video.fps,
    hardwareAcceleration: 'no-preference',
  };
  if (video.encoder.kind === 'webcodecs' && video.encoder.codec === 'h264') {
    config.avc = { format: 'avc' };
  }
  return config;
}

/** The `AudioEncoderConfig` of the built-in encoder (Opus). */
export function audioEncoderConfig(): AudioEncoderConfig {
  return {
    codec: 'opus',
    sampleRate: EXPORT_SAMPLE_RATE,
    numberOfChannels: EXPORT_AUDIO_CHANNELS,
    bitrate: OPUS_BITRATE,
    // Microseconds.
    opus: { frameDuration: 20_000 },
  };
}
