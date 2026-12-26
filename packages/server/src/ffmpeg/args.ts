// The command line of an ffmpeg export. Pure, so that the arguments of every encoder and preset
// are tested without ffmpeg.

import type {
  FfmpegEncoderFamily,
  FfmpegVideoEncoder,
  QualityPreset,
  RawFrameFormat,
  YuvLayout,
} from '@ord/core';
import {
  EXPORT_AUDIO_CHANNELS,
  EXPORT_SAMPLE_RATE,
  encoderYuvLayout,
  ffmpegEncoderFamily,
  videoBitrate,
} from '@ord/core';

export interface FfmpegExportArguments {
  encoder: FfmpegVideoEncoder;
  quality: QualityPreset;
  frame: RawFrameFormat;
  /** The raw audio file (absolute). */
  audioFile: string;
  /** Bits per second, one of `AAC_BITRATES`. */
  audioBitrate: number;
  /** The encoder's thread count (`-threads`); 0 or left out lets ffmpeg choose. */
  threads?: number;
  /** The temporary output file (absolute; written as MP4 whatever its extension). */
  outputFile: string;
}

const PRESETS: Readonly<Record<FfmpegEncoderFamily, readonly [string, string, string, string]>> = {
  libx264: ['veryfast', 'fast', 'medium', 'slow'],
  nvenc: ['p2', 'p4', 'p5', 'p7'],
  qsv: ['veryfast', 'fast', 'medium', 'veryslow'],
  amf: ['speed', 'balanced', 'quality', 'quality'],
};

const QUALITY_INDEX: Readonly<Record<QualityPreset, 0 | 1 | 2 | 3>> = {
  draft: 0,
  balanced: 1,
  high: 2,
  archive: 3,
};

function encoderOptions(family: FfmpegEncoderFamily, quality: QualityPreset): string[] {
  const preset = PRESETS[family][QUALITY_INDEX[quality]];
  switch (family) {
    case 'libx264':
    case 'qsv':
      return ['-preset', preset];
    case 'nvenc':
      return ['-preset', preset, '-rc', 'vbr'];
    case 'amf':
      return ['-quality', preset, '-rc', 'vbr_peak'];
  }
}

/**
 * Raw video carries no colour tags, and ffmpeg 8 takes untagged YUV for full range and squeezes
 * its levels to limited range again: frames packed on the GPU in BT.709 limited range are only
 * labelled.
 */
function colourFilter(input: RawFrameFormat['pixelFormat'], output: YuvLayout): string[] {
  if (input === output) return ['-vf', 'setparams=range=tv:colorspace=bt709'];
  const from = input === 'rgba' ? '' : 'in_color_matrix=bt709:in_range=tv:';
  return ['-vf', `scale=${from}out_color_matrix=bt709:out_range=tv,format=${output}`];
}

export function ffmpegExportArgs(options: FfmpegExportArguments): string[] {
  const { encoder, quality, frame } = options;
  const family = ffmpegEncoderFamily(encoder);
  const pixelFormat = encoderYuvLayout(encoder);
  const bitrate = videoBitrate(quality, frame.width, frame.height, frame.fps);
  return [
    ...['-hide_banner', '-nostats', '-loglevel', 'error', '-progress', 'pipe:2', '-y'],
    ...['-f', 'f32le', '-ar', String(EXPORT_SAMPLE_RATE), '-ac', String(EXPORT_AUDIO_CHANNELS)],
    ...['-i', options.audioFile],
    ...['-f', 'rawvideo', '-pix_fmt', frame.pixelFormat, '-s', `${frame.width}x${frame.height}`],
    ...['-r', String(frame.fps), '-i', 'pipe:0'],
    ...['-map', '1:v:0', '-map', '0:a:0'],
    ...colourFilter(frame.pixelFormat, pixelFormat),
    ...['-c:v', encoder, ...encoderOptions(family, quality)],
    // An output option: it limits the encoder, not the decoding of the raw input.
    ...((options.threads ?? 0) > 0 ? ['-threads', String(options.threads)] : []),
    ...[
      '-b:v',
      String(bitrate),
      '-maxrate',
      String(bitrate * 1.5),
      '-bufsize',
      String(bitrate * 2),
    ],
    ...['-pix_fmt', pixelFormat, '-g', String(frame.fps * 2)],
    ...['-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709'],
    ...['-color_range', 'tv'],
    // Tagged `hvc1` so that players on every system accept HEVC.
    ...(encoder.startsWith('hevc_') ? ['-tag:v', 'hvc1'] : []),
    ...['-c:a', 'aac', '-b:a', String(options.audioBitrate)],
    ...['-movflags', '+faststart', '-f', 'mp4', options.outputFile],
  ];
}

/** Null when the block has no frame count. */
export function parseFfmpegProgress(block: string): { frame: number; end: boolean } | null {
  let frame: number | null = null;
  let end = false;
  for (const line of block.split(/\r?\n/)) {
    const separator = line.indexOf('=');
    if (separator < 0) continue;
    const key = line.slice(0, separator).trim();
    const value = line.slice(separator + 1).trim();
    if (key === 'frame' && /^\d+$/.test(value)) frame = Number(value);
    else if (key === 'progress') end = value === 'end';
  }
  return frame === null ? null : { frame, end };
}
