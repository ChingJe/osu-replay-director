import type { FrameRate, QualityPreset, VideoSettings, WebCodecsCodec } from '@ord/core';
import {
  DEFAULT_VIDEO_SETTINGS,
  FRAME_RATES,
  OUTPUT_RESOLUTIONS,
  QUALITY_PRESETS,
} from '@ord/core';
import { describe, expect, it } from 'vitest';
import {
  audioEncoderConfig,
  videoCodecString,
  videoEncoderConfig,
} from '../src/export/encode/codecs.ts';

function video(
  codec: WebCodecsCodec,
  height: number,
  fps: FrameRate,
  quality: VideoSettings['quality'] = 'high',
): VideoSettings {
  const size = OUTPUT_RESOLUTIONS.find((resolution) => resolution.height === height);
  if (!size) throw new Error(`no ${height}p`);
  return {
    ...DEFAULT_VIDEO_SETTINGS,
    ...size,
    fps,
    quality,
    encoder: { kind: 'webcodecs', codec },
  };
}

/**
 * The codec string of every output size (rows) at every frame rate (columns: 30, 60, 120, 240)
 * at one quality preset.
 */
function table(codec: WebCodecsCodec, quality: QualityPreset): Record<string, string[]> {
  const rows: Record<string, string[]> = {};
  for (const { height } of OUTPUT_RESOLUTIONS) {
    rows[`${height}p`] = FRAME_RATES.map((fps) =>
      videoCodecString(video(codec, height, fps, quality)),
    );
  }
  return rows;
}

function tables(codec: WebCodecsCodec): Record<QualityPreset, Record<string, string[]>> {
  return Object.fromEntries(
    QUALITY_PRESETS.map((quality) => [quality, table(codec, quality)]),
  ) as Record<QualityPreset, Record<string, string[]>>;
}

describe('videoCodecString', () => {
  it('picks the lowest H.264 level (High profile) that holds the size, frame rate and bitrate', () => {
    expect(tables('h264')).toEqual({
      draft: {
        '720p': ['avc1.64001f', 'avc1.640020', 'avc1.64002a', 'avc1.640033'],
        '1080p': ['avc1.640028', 'avc1.64002a', 'avc1.640033', 'avc1.640034'],
        '1440p': ['avc1.640032', 'avc1.640033', 'avc1.640034', 'avc1.64003c'],
        '2160p': ['avc1.640033', 'avc1.640034', 'avc1.64003c', 'avc1.64003d'],
      },
      balanced: {
        '720p': ['avc1.64001f', 'avc1.640020', 'avc1.64002a', 'avc1.640033'],
        '1080p': ['avc1.640028', 'avc1.64002a', 'avc1.640033', 'avc1.640034'],
        '1440p': ['avc1.640032', 'avc1.640033', 'avc1.640034', 'avc1.64003c'],
        '2160p': ['avc1.640033', 'avc1.640034', 'avc1.64003c', 'avc1.64003d'],
      },
      // 1080p30: 19.8 Mbit/s, 1.5× is above level 4.0's 25 Mbit/s.
      high: {
        '720p': ['avc1.64001f', 'avc1.640020', 'avc1.64002a', 'avc1.640033'],
        '1080p': ['avc1.640029', 'avc1.64002a', 'avc1.640033', 'avc1.640034'],
        '1440p': ['avc1.640032', 'avc1.640033', 'avc1.640034', 'avc1.64003c'],
        '2160p': ['avc1.640033', 'avc1.640034', 'avc1.64003c', 'avc1.64003d'],
      },
      archive: {
        '720p': ['avc1.640029', 'avc1.640029', 'avc1.640032', 'avc1.640033'],
        '1080p': ['avc1.640032', 'avc1.640032', 'avc1.640033', 'avc1.640034'],
        '1440p': ['avc1.640032', 'avc1.640033', 'avc1.64003d', 'avc1.64003d'],
        '2160p': ['avc1.64003d', 'avc1.64003d', 'avc1.64003e', 'avc1.64003e'],
      },
    });
  });

  it('picks the lowest AV1 level and tier (Main profile, 8 bits) that holds them', () => {
    expect(tables('av1')).toEqual({
      draft: {
        '720p': ['av01.0.05M.08', 'av01.0.08M.08', 'av01.0.09M.08', 'av01.0.12M.08'],
        '1080p': ['av01.0.08M.08', 'av01.0.09M.08', 'av01.0.12M.08', 'av01.0.13M.08'],
        '1440p': ['av01.0.12M.08', 'av01.0.12M.08', 'av01.0.13M.08', 'av01.0.14M.08'],
        // 2160p30: 22.6 Mbit/s, 1.5× is above level 5.0's Main tier (30 Mbit/s).
        '2160p': ['av01.0.12H.08', 'av01.0.13H.08', 'av01.0.14H.08', 'av01.0.17M.08'],
      },
      balanced: {
        '720p': ['av01.0.05M.08', 'av01.0.08M.08', 'av01.0.09M.08', 'av01.0.12M.08'],
        '1080p': ['av01.0.08H.08', 'av01.0.09H.08', 'av01.0.12H.08', 'av01.0.13H.08'],
        '1440p': ['av01.0.12H.08', 'av01.0.12H.08', 'av01.0.13H.08', 'av01.0.14H.08'],
        '2160p': ['av01.0.12H.08', 'av01.0.13H.08', 'av01.0.14H.08', 'av01.0.17H.08'],
      },
      high: {
        '720p': ['av01.0.08H.08', 'av01.0.08H.08', 'av01.0.09H.08', 'av01.0.12H.08'],
        '1080p': ['av01.0.08H.08', 'av01.0.09H.08', 'av01.0.12H.08', 'av01.0.13H.08'],
        '1440p': ['av01.0.12H.08', 'av01.0.12H.08', 'av01.0.13H.08', 'av01.0.14H.08'],
        '2160p': ['av01.0.13H.08', 'av01.0.14H.08', 'av01.0.14H.08', 'av01.0.17H.08'],
      },
      // 2160p120 and 240 need more than level 6.2's High tier (800 Mbit/s): the highest level.
      archive: {
        '720p': ['av01.0.09H.08', 'av01.0.12H.08', 'av01.0.12H.08', 'av01.0.13H.08'],
        '1080p': ['av01.0.12H.08', 'av01.0.13H.08', 'av01.0.14H.08', 'av01.0.14H.08'],
        '1440p': ['av01.0.13H.08', 'av01.0.14H.08', 'av01.0.17H.08', 'av01.0.17H.08'],
        '2160p': ['av01.0.17H.08', 'av01.0.17H.08', 'av01.0.18H.08', 'av01.0.18H.08'],
      },
    });
  });

  it('refuses videos of the ffmpeg encoder', () => {
    const settings: VideoSettings = {
      ...DEFAULT_VIDEO_SETTINGS,
      encoder: { kind: 'ffmpeg', encoder: 'libx264', audioBitrate: 192_000 },
    };
    expect(() => videoCodecString(settings)).toThrow();
    expect(() => videoEncoderConfig(settings)).toThrow();
  });
});

describe('videoEncoderConfig', () => {
  it('configures variable bitrate at the preset’s rate, for quality', () => {
    expect(videoEncoderConfig(video('h264', 1080, 60, 'balanced'))).toEqual({
      codec: 'avc1.64002a',
      width: 1920,
      height: 1080,
      bitrate: 16_000_000,
      bitrateMode: 'variable',
      latencyMode: 'quality',
      framerate: 60,
      hardwareAcceleration: 'no-preference',
      avc: { format: 'avc' },
    });
    expect(videoEncoderConfig(video('av1', 2160, 30, 'draft'))).toEqual({
      codec: 'av01.0.12H.08',
      width: 3840,
      height: 2160,
      bitrate: 22_600_000,
      bitrateMode: 'variable',
      latencyMode: 'quality',
      framerate: 30,
      hardwareAcceleration: 'no-preference',
    });
  });
});

describe('videoEncoderConfig acceleration', () => {
  it('lets the browser choose by default, and asks for software when told to', () => {
    const settings = video('h264', 1080, 60, 'balanced');
    expect(videoEncoderConfig(settings).hardwareAcceleration).toBe('no-preference');
    const software = videoEncoderConfig(settings, 'prefer-software');
    expect(software.hardwareAcceleration).toBe('prefer-software');
    // Everything else is the same: only who encodes changes.
    expect({ ...software, hardwareAcceleration: 'no-preference' }).toEqual(
      videoEncoderConfig(settings),
    );
  });
});

describe('audioEncoderConfig', () => {
  it('encodes 48 kHz stereo Opus in 20 ms frames', () => {
    expect(audioEncoderConfig()).toEqual({
      codec: 'opus',
      sampleRate: 48_000,
      numberOfChannels: 2,
      bitrate: 192_000,
      opus: { frameDuration: 20_000 },
    });
  });
});
