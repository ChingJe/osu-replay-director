/**
 * The WebCodecs configurations of the built-in encoder. Chromium (Electron) encodes H.264 and
 * AV1 video and Opus audio; it cannot encode AAC, so the built-in encoder always writes Opus.
 *
 * - H.264: High profile, `avc1.64` + the lowest level of H.264's table whose macroblock rate,
 *   frame size and bitrate (1.5× the target, see `BITRATE_MARGIN`) fit, `avc: { format: 'avc' }`.
 *   At the High preset: 4.2 for 1080p60, 5.1 for 1440p60, 5.2 for 2160p60.
 * - AV1: Main profile, 8 bits, `av01.0.<level><tier>.08` with the lowest level of AV1's table
 *   whose picture size and display rate fit and whose Main (`M`) or else High (`H`) tier allows
 *   the bitrate; the High tier comes before a higher level. At the High preset: 4.1 High tier
 *   for 1080p60, 5.2 High tier for 2160p60.
 * - Both: `bitrateMode: 'variable'`, `bitrate: videoBitrate(…)`, `latencyMode: 'quality'`,
 *   `framerate: fps`, `hardwareAcceleration: 'no-preference'` (`'prefer-software'` when the
 *   graphics card's encoder stopped answering, or the user chose software); a keyframe every 2
 *   seconds.
 * - Opus: 48 kHz stereo at `OPUS_BITRATE`, 20 ms frames.
 *
 * A configuration `VideoEncoder.isConfigSupported` refuses fails the job with
 * ENCODER_UNAVAILABLE before anything is rendered.
 */

import type { VideoSettings } from '@ord/core';
import { EXPORT_AUDIO_CHANNELS, EXPORT_SAMPLE_RATE, OPUS_BITRATE, videoBitrate } from '@ord/core';

/**
 * The level must also allow the bitrate: a decoder may refuse (or a player stutter on) a stream
 * above its level's maximum. WebCodecs' variable bitrate is a target with no cap, so a busy
 * scene runs above it; the level allows this many times the target.
 */
const BITRATE_MARGIN = 1.5;

/**
 * H.264's levels (Table A-1 of the standard): the most macroblocks per second and per frame,
 * and the most bits per second of the High profile (MaxBR × 1.25, Table A-1 and A.3.3). The
 * level is written as ten times its number (4.2 → 42).
 */
const H264_LEVELS: readonly {
  level: number;
  macroblocksPerSecond: number;
  frameMacroblocks: number;
  maxBitrate: number;
}[] = [
  { level: 10, macroblocksPerSecond: 1_485, frameMacroblocks: 99, maxBitrate: 80_000 },
  { level: 11, macroblocksPerSecond: 3_000, frameMacroblocks: 396, maxBitrate: 240_000 },
  { level: 12, macroblocksPerSecond: 6_000, frameMacroblocks: 396, maxBitrate: 480_000 },
  { level: 13, macroblocksPerSecond: 11_880, frameMacroblocks: 396, maxBitrate: 960_000 },
  { level: 20, macroblocksPerSecond: 11_880, frameMacroblocks: 396, maxBitrate: 2_500_000 },
  { level: 21, macroblocksPerSecond: 19_800, frameMacroblocks: 792, maxBitrate: 5_000_000 },
  { level: 22, macroblocksPerSecond: 20_250, frameMacroblocks: 1_620, maxBitrate: 5_000_000 },
  { level: 30, macroblocksPerSecond: 40_500, frameMacroblocks: 1_620, maxBitrate: 12_500_000 },
  { level: 31, macroblocksPerSecond: 108_000, frameMacroblocks: 3_600, maxBitrate: 17_500_000 },
  { level: 32, macroblocksPerSecond: 216_000, frameMacroblocks: 5_120, maxBitrate: 25_000_000 },
  { level: 40, macroblocksPerSecond: 245_760, frameMacroblocks: 8_192, maxBitrate: 25_000_000 },
  { level: 41, macroblocksPerSecond: 245_760, frameMacroblocks: 8_192, maxBitrate: 62_500_000 },
  { level: 42, macroblocksPerSecond: 522_240, frameMacroblocks: 8_704, maxBitrate: 62_500_000 },
  { level: 50, macroblocksPerSecond: 589_824, frameMacroblocks: 22_080, maxBitrate: 168_750_000 },
  { level: 51, macroblocksPerSecond: 983_040, frameMacroblocks: 36_864, maxBitrate: 300_000_000 },
  {
    level: 52,
    macroblocksPerSecond: 2_073_600,
    frameMacroblocks: 36_864,
    maxBitrate: 300_000_000,
  },
  {
    level: 60,
    macroblocksPerSecond: 4_177_920,
    frameMacroblocks: 139_264,
    maxBitrate: 300_000_000,
  },
  {
    level: 61,
    macroblocksPerSecond: 8_355_840,
    frameMacroblocks: 139_264,
    maxBitrate: 600_000_000,
  },
  {
    level: 62,
    macroblocksPerSecond: 16_711_680,
    frameMacroblocks: 139_264,
    maxBitrate: 1_000_000_000,
  },
];

/**
 * AV1's levels (Annex A of the specification): the largest picture (samples, width, height),
 * the most samples shown per second, and the most bits per second of the Main tier and of the
 * High tier (levels 4.0 and up only; the Main profile's factor is 1). `index` is the
 * `seq_level_idx` of the codec string (level X.Y is (X − 2) × 4 + Y).
 */
const AV1_LEVELS: readonly {
  index: number;
  pictureSize: number;
  width: number;
  height: number;
  displayRate: number;
  mainBitrate: number;
  highBitrate: number | null;
}[] = [
  {
    index: 0,
    pictureSize: 147_456,
    width: 2_048,
    height: 1_152,
    displayRate: 4_423_680,
    mainBitrate: 1_500_000,
    highBitrate: null,
  },
  {
    index: 1,
    pictureSize: 278_784,
    width: 2_816,
    height: 1_584,
    displayRate: 8_363_520,
    mainBitrate: 3_000_000,
    highBitrate: null,
  },
  {
    index: 4,
    pictureSize: 665_856,
    width: 4_352,
    height: 2_448,
    displayRate: 19_975_680,
    mainBitrate: 6_000_000,
    highBitrate: null,
  },
  {
    index: 5,
    pictureSize: 1_065_024,
    width: 5_504,
    height: 3_096,
    displayRate: 31_950_720,
    mainBitrate: 10_000_000,
    highBitrate: null,
  },
  {
    index: 8,
    pictureSize: 2_359_296,
    width: 6_144,
    height: 3_456,
    displayRate: 70_778_880,
    mainBitrate: 12_000_000,
    highBitrate: 30_000_000,
  },
  {
    index: 9,
    pictureSize: 2_359_296,
    width: 6_144,
    height: 3_456,
    displayRate: 141_557_760,
    mainBitrate: 20_000_000,
    highBitrate: 50_000_000,
  },
  {
    index: 12,
    pictureSize: 8_912_896,
    width: 8_192,
    height: 4_352,
    displayRate: 267_386_880,
    mainBitrate: 30_000_000,
    highBitrate: 100_000_000,
  },
  {
    index: 13,
    pictureSize: 8_912_896,
    width: 8_192,
    height: 4_352,
    displayRate: 534_773_760,
    mainBitrate: 40_000_000,
    highBitrate: 160_000_000,
  },
  {
    index: 14,
    pictureSize: 8_912_896,
    width: 8_192,
    height: 4_352,
    displayRate: 1_069_547_520,
    mainBitrate: 60_000_000,
    highBitrate: 240_000_000,
  },
  {
    index: 16,
    pictureSize: 35_651_584,
    width: 16_384,
    height: 8_704,
    displayRate: 1_069_547_520,
    mainBitrate: 60_000_000,
    highBitrate: 240_000_000,
  },
  {
    index: 17,
    pictureSize: 35_651_584,
    width: 16_384,
    height: 8_704,
    displayRate: 2_139_095_040,
    mainBitrate: 100_000_000,
    highBitrate: 480_000_000,
  },
  {
    index: 18,
    pictureSize: 35_651_584,
    width: 16_384,
    height: 8_704,
    displayRate: 4_278_190_080,
    mainBitrate: 160_000_000,
    highBitrate: 800_000_000,
  },
];

/** The target bitrate of the video: what the encoder is configured with and the level allows. */
function targetBitrate(video: VideoSettings): number {
  return videoBitrate(video.quality, video.width, video.height, video.fps);
}

/** The H.264 level (times ten) for a size, frame rate and bitrate; the highest when none fits. */
function h264Level(width: number, height: number, fps: number, bitrate: number): number {
  const frameMacroblocks = Math.ceil(width / 16) * Math.ceil(height / 16);
  const fits = H264_LEVELS.find(
    (entry) =>
      entry.frameMacroblocks >= frameMacroblocks &&
      entry.macroblocksPerSecond >= frameMacroblocks * fps &&
      entry.maxBitrate >= bitrate * BITRATE_MARGIN,
  );
  return fits?.level ?? 62;
}

/**
 * AV1's `seq_level_idx` and tier for a size, frame rate and bitrate: at each level the Main tier,
 * then the High tier, before the next level; the highest level's High tier when none fits.
 */
function av1Level(
  width: number,
  height: number,
  fps: number,
  bitrate: number,
): { index: number; tier: 'M' | 'H' } {
  const pictureSize = width * height;
  const needed = bitrate * BITRATE_MARGIN;
  for (const entry of AV1_LEVELS) {
    const holds =
      entry.pictureSize >= pictureSize &&
      entry.width >= width &&
      entry.height >= height &&
      entry.displayRate >= pictureSize * fps;
    if (!holds) continue;
    if (entry.mainBitrate >= needed) return { index: entry.index, tier: 'M' };
    if (entry.highBitrate !== null && entry.highBitrate >= needed) {
      return { index: entry.index, tier: 'H' };
    }
  }
  return { index: 18, tier: 'H' };
}

/** The codec string of the video, e.g. `avc1.64002a` or `av01.0.09M.08`. */
export function videoCodecString(video: VideoSettings): string {
  if (video.encoder.kind !== 'webcodecs') {
    throw new Error('The video is not encoded by the built-in encoder.');
  }
  const { width, height, fps } = video;
  const bitrate = targetBitrate(video);
  if (video.encoder.codec === 'h264') {
    const level = h264Level(width, height, fps, bitrate).toString(16).padStart(2, '0');
    // profile_idc 100 (High), no constraint flags, the level.
    return `avc1.6400${level}`;
  }
  const { index, tier } = av1Level(width, height, fps, bitrate);
  return `av01.0.${String(index).padStart(2, '0')}${tier}.08`;
}

/**
 * Which encoder the browser may use: `no-preference` lets it choose the graphics card's, which is
 * fastest but depends on the driver; `prefer-software` asks for the encoder that runs on the CPU.
 */
export type Acceleration = 'no-preference' | 'prefer-software';

/**
 * The full `VideoEncoderConfig` of the built-in encoder (its encoder must be `webcodecs`), for
 * the encoder the browser chooses unless `acceleration` says software.
 */
export function videoEncoderConfig(
  video: VideoSettings,
  acceleration: Acceleration = 'no-preference',
): VideoEncoderConfig {
  const config: VideoEncoderConfig = {
    codec: videoCodecString(video),
    width: video.width,
    height: video.height,
    bitrate: targetBitrate(video),
    bitrateMode: 'variable',
    latencyMode: 'quality',
    framerate: video.fps,
    hardwareAcceleration: acceleration,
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
