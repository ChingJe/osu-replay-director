import type { FfmpegVideoEncoder, QualityPreset, RawFrameFormat } from '@ord/core';
import { FFMPEG_VIDEO_ENCODERS, QUALITY_PRESETS, encoderYuvLayout } from '@ord/core';
import { describe, expect, it } from 'vitest';
import { ffmpegExportArgs, parseFfmpegProgress } from '../src/ffmpeg/args.ts';

const FRAME: RawFrameFormat = { width: 1920, height: 1080, fps: 60, pixelFormat: 'rgba' };

function args(
  encoder: FfmpegVideoEncoder,
  quality: QualityPreset = 'balanced',
  frame: RawFrameFormat = FRAME,
  threads?: number,
): string[] {
  return ffmpegExportArgs({
    encoder,
    quality,
    frame,
    audioFile: '/tmp/job/audio.f32',
    audioBitrate: 256_000,
    outputFile: '/videos/My video.mp4.part',
    ...(threads === undefined ? {} : { threads }),
  });
}

/** The value after `flag` (its first occurrence after `from`). */
function option(list: readonly string[], flag: string, from = 0): string | undefined {
  const index = list.indexOf(flag, from);
  return index < 0 ? undefined : list[index + 1];
}

describe('ffmpegExportArgs', () => {
  it('passes no thread count by default or for automatic (0)', () => {
    for (const encoder of FFMPEG_VIDEO_ENCODERS) {
      expect(args(encoder)).not.toContain('-threads');
      expect(args(encoder, 'balanced', FRAME, 0)).not.toContain('-threads');
    }
  });

  it('passes a chosen thread count to every encoder, as an output option after its codec', () => {
    for (const encoder of FFMPEG_VIDEO_ENCODERS) {
      const list = args(encoder, 'balanced', FRAME, 4);
      expect(list.filter((item) => item === '-threads')).toHaveLength(1);
      expect(option(list, '-threads')).toBe('4');
      // After the last input and the codec, so that it limits the encoder and not the raw input.
      expect(list.indexOf('-threads')).toBeGreaterThan(list.indexOf('-c:v'));
      expect(list.indexOf('-threads')).toBeLessThan(list.indexOf('-c:a'));
    }
  });

  it('reads the audio file first and the raw frames from standard input second', () => {
    const list = args('libx264');
    expect(list.slice(0, 7)).toEqual([
      '-hide_banner',
      '-nostats',
      '-loglevel',
      'error',
      '-progress',
      'pipe:2',
      '-y',
    ]);
    const firstInput = list.indexOf('-i');
    expect(list.slice(firstInput - 6, firstInput + 2)).toEqual([
      '-f',
      'f32le',
      '-ar',
      '48000',
      '-ac',
      '2',
      '-i',
      '/tmp/job/audio.f32',
    ]);
    const secondInput = list.indexOf('-i', firstInput + 1);
    expect(list.slice(firstInput + 2, secondInput + 2)).toEqual([
      '-f',
      'rawvideo',
      '-pix_fmt',
      'rgba',
      '-s',
      '1920x1080',
      '-r',
      '60',
      '-i',
      'pipe:0',
    ]);
    expect(option(list, '-map')).toBe('1:v:0');
    expect(option(list, '-map', list.indexOf('-map') + 2)).toBe('0:a:0');
  });

  it('writes BT.709 limited range MP4 with AAC, keyframes every 2 seconds and fast start', () => {
    const list = args('libx264');
    expect(option(list, '-vf')).toBe('scale=out_color_matrix=bt709:out_range=tv,format=yuv420p');
    expect(option(list, '-color_primaries')).toBe('bt709');
    expect(option(list, '-color_trc')).toBe('bt709');
    expect(option(list, '-colorspace')).toBe('bt709');
    expect(option(list, '-color_range')).toBe('tv');
    expect(option(list, '-g')).toBe('120');
    expect(option(list, '-c:a')).toBe('aac');
    expect(option(list, '-b:a')).toBe('256000');
    expect(option(list, '-movflags')).toBe('+faststart');
    expect(list.slice(-3)).toEqual(['-f', 'mp4', '/videos/My video.mp4.part']);
    expect(list).not.toContain('-tag:v');
  });

  it('targets the preset bitrate with a peak of 1.5× and a buffer of 2×', () => {
    const list = args('h264_nvenc', 'high');
    expect(option(list, '-b:v')).toBe('28000000');
    expect(option(list, '-maxrate')).toBe('42000000');
    expect(option(list, '-bufsize')).toBe('56000000');
    const small = args('libx264', 'draft', { ...FRAME, width: 1280, height: 720, fps: 30 });
    expect(option(small, '-b:v')).toBe('2500000');
    expect(option(small, '-g')).toBe('60');
    expect(option(small, '-s')).toBe('1280x720');
  });

  it('uses each encoder family’s presets and rate control', () => {
    const presets = (encoder: FfmpegVideoEncoder, flag: string) =>
      QUALITY_PRESETS.map((quality) => option(args(encoder, quality), flag));
    expect(presets('libx264', '-preset')).toEqual(['veryfast', 'fast', 'medium', 'slow']);
    expect(presets('hevc_nvenc', '-preset')).toEqual(['p2', 'p4', 'p5', 'p7']);
    expect(presets('av1_qsv', '-preset')).toEqual(['veryfast', 'fast', 'medium', 'veryslow']);
    expect(presets('h264_amf', '-quality')).toEqual(['speed', 'balanced', 'quality', 'quality']);
    expect(option(args('libx264'), '-rc')).toBeUndefined();
    expect(option(args('av1_nvenc'), '-rc')).toBe('vbr');
    expect(option(args('h264_qsv'), '-rc')).toBeUndefined();
    expect(option(args('hevc_amf'), '-rc')).toBe('vbr_peak');
  });

  it('hands the hardware encoders their pixel format', () => {
    const output = (encoder: FfmpegVideoEncoder) => {
      const list = args(encoder);
      return option(list, '-pix_fmt', list.indexOf('-c:v'));
    };
    expect(output('libx264')).toBe('yuv420p');
    expect(output('h264_nvenc')).toBe('yuv420p');
    expect(output('hevc_qsv')).toBe('nv12');
    expect(output('av1_amf')).toBe('nv12');
    expect(option(args('h264_qsv'), '-vf')).toBe(
      'scale=out_color_matrix=bt709:out_range=tv,format=nv12',
    );
  });

  it('tags HEVC as hvc1', () => {
    for (const encoder of ['hevc_nvenc', 'hevc_qsv', 'hevc_amf'] as const) {
      expect(option(args(encoder), '-tag:v')).toBe('hvc1');
    }
  });

  it('passes frames in the encoder’s own YUV layout through, only labelled as BT.709 limited range', () => {
    for (const encoder of FFMPEG_VIDEO_ENCODERS) {
      const layout = encoderYuvLayout(encoder);
      const list = args(encoder, 'balanced', { ...FRAME, pixelFormat: layout });
      expect(option(list, '-vf'), encoder).toBe('setparams=range=tv:colorspace=bt709');
      const input = list.indexOf('rawvideo');
      expect(list.slice(input, input + 5)).toEqual([
        'rawvideo',
        '-pix_fmt',
        layout,
        '-s',
        '1920x1080',
      ]);
      // The output tags are the same as for rgba frames.
      expect(option(list, '-colorspace')).toBe('bt709');
      expect(option(list, '-color_range')).toBe('tv');
      expect(option(list, '-pix_fmt', list.indexOf('-c:v'))).toBe(layout);
    }
  });

  it('repacks YUV frames of the other layout, keeping BT.709 limited range', () => {
    expect(option(args('libx264', 'balanced', { ...FRAME, pixelFormat: 'nv12' }), '-vf')).toBe(
      'scale=in_color_matrix=bt709:in_range=tv:out_color_matrix=bt709:out_range=tv,format=yuv420p',
    );
    expect(option(args('h264_qsv', 'balanced', { ...FRAME, pixelFormat: 'yuv420p' }), '-vf')).toBe(
      'scale=in_color_matrix=bt709:in_range=tv:out_color_matrix=bt709:out_range=tv,format=nv12',
    );
  });

  it('matches the snapshot of every encoder and preset', () => {
    const table: Record<string, Record<string, string>> = {};
    for (const encoder of FFMPEG_VIDEO_ENCODERS) {
      const row: Record<string, string> = {};
      for (const quality of QUALITY_PRESETS) row[quality] = args(encoder, quality).join(' ');
      table[encoder] = row;
    }
    expect(table).toMatchSnapshot();
  });
});

describe('parseFfmpegProgress', () => {
  it('reads the frame count and whether ffmpeg is done', () => {
    const block = [
      'frame=120',
      'fps=59.94',
      'stream_0_0_q=28.0',
      'bitrate=1234.5kbits/s',
      'total_size=262192',
      'out_time_us=2000000',
      'out_time=00:00:02.000000',
      'speed=   1x',
      'progress=continue',
    ].join('\n');
    expect(parseFfmpegProgress(block)).toEqual({ frame: 120, end: false });
    expect(parseFfmpegProgress('frame=300\r\nprogress=end\r\n')).toEqual({ frame: 300, end: true });
  });

  it('is null without a frame count', () => {
    expect(parseFfmpegProgress('out_time_us=1000\nprogress=continue')).toBeNull();
    expect(parseFfmpegProgress('frame=N/A\nprogress=continue')).toBeNull();
    expect(parseFfmpegProgress('')).toBeNull();
  });
});
