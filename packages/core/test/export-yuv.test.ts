import { describe, expect, it } from 'vitest';
import {
  FFMPEG_VIDEO_ENCODERS,
  canPackYuv,
  encoderYuvLayout,
  ffmpegEncoderFamily,
  rawFrameBytes,
} from '../src/index.ts';
import type { FfmpegVideoEncoder } from '../src/index.ts';
import { CHROMA_TAPS } from '../src/export/yuv.ts';

describe('the YUV layout of each encoder', () => {
  it('gives nv12 to QSV and AMF and yuv420p to the rest, encoder by encoder', () => {
    const expected: Record<FfmpegVideoEncoder, 'yuv420p' | 'nv12'> = {
      libx264: 'yuv420p',
      h264_nvenc: 'yuv420p',
      hevc_nvenc: 'yuv420p',
      av1_nvenc: 'yuv420p',
      h264_qsv: 'nv12',
      hevc_qsv: 'nv12',
      av1_qsv: 'nv12',
      h264_amf: 'nv12',
      hevc_amf: 'nv12',
      av1_amf: 'nv12',
    };
    expect(Object.keys(expected).sort()).toEqual([...FFMPEG_VIDEO_ENCODERS].sort());
    for (const encoder of FFMPEG_VIDEO_ENCODERS) {
      expect(encoderYuvLayout(encoder), encoder).toBe(expected[encoder]);
    }
  });

  it('has one family rule for presets and layouts', () => {
    expect(FFMPEG_VIDEO_ENCODERS.map(ffmpegEncoderFamily)).toEqual([
      'libx264',
      'nvenc',
      'nvenc',
      'nvenc',
      'qsv',
      'qsv',
      'qsv',
      'amf',
      'amf',
      'amf',
    ]);
  });
});

describe('which frames can be packed on the GPU', () => {
  it('takes the sizes of the video settings and refuses ones its rows do not fit', () => {
    for (const [width, height] of [
      [1280, 720],
      [1920, 1080],
      [2560, 1440],
      [3840, 2160],
    ] as const) {
      expect(canPackYuv(width, height), `${width}×${height}`).toBe(true);
    }
    expect(canPackYuv(854, 480)).toBe(false);
    expect(canPackYuv(1920, 1082)).toBe(false);
    expect(canPackYuv(1921, 1080)).toBe(false);
    expect(canPackYuv(0, 0)).toBe(false);
  });
});

describe('raw frame sizes', () => {
  it('is 4 bytes a pixel for rgba and 12 bits for both YUV layouts', () => {
    const size = { width: 1920, height: 1080 };
    expect(rawFrameBytes({ ...size, pixelFormat: 'rgba' })).toBe(8_294_400);
    expect(rawFrameBytes({ ...size, pixelFormat: 'yuv420p' })).toBe(3_110_400);
    expect(rawFrameBytes({ ...size, pixelFormat: 'nv12' })).toBe(3_110_400);
  });
});

describe('the chroma filter', () => {
  it('adds up to 1 and is symmetric', () => {
    expect(CHROMA_TAPS.reduce((sum, tap) => sum + tap, 0)).toBeCloseTo(1, 12);
    expect(CHROMA_TAPS).toEqual([...CHROMA_TAPS].reverse());
  });
});
