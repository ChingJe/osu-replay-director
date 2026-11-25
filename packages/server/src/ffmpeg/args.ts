/**
 * The command line of an ffmpeg export. Pure, so that the arguments of every encoder and preset
 * are tested without ffmpeg.
 *
 * Inputs: the mixed audio as raw 32-bit float stereo at 48 kHz from a temporary file, and the
 * frames as raw video on standard input: `rgba` (converted to the encoder's YUV here), or YUV 4:2:0
 * in the encoder's own layout (`encoderYuvLayout`; BT.709 limited range, made by the renderer, so
 * no filter is needed). Output: MP4 with BT.709 colour (limited range, 4:2:0),
 * AAC audio, `+faststart`, written to the temporary path given (renamed when done). Progress goes
 * to standard error as `-progress pipe:2` key=value blocks (see `parseFfmpegProgress`), with the
 * usual statistics off (`-nostats`, `-loglevel error`).
 *
 * The video bitrate is `videoBitrate(quality, …)`, used as the target of each encoder's
 * variable-bitrate mode with a peak of 1.5× and a buffer of 2× it:
 *
 * | encoder | arguments |
 * | --- | --- |
 * | libx264 | `-preset` veryfast / fast / medium / slow (draft / balanced / high / archive), `-b:v`, `-maxrate`, `-bufsize`, `-pix_fmt yuv420p` |
 * | *_nvenc | `-preset` p2 / p4 / p5 / p7, `-rc vbr`, `-b:v`, `-maxrate`, `-bufsize`, `-pix_fmt yuv420p` |
 * | *_qsv | `-preset` veryfast / fast / medium / veryslow, `-b:v`, `-maxrate`, `-bufsize`, `-pix_fmt nv12` |
 * | *_amf | `-quality` speed / balanced / quality / quality, `-rc vbr_peak`, `-b:v`, `-maxrate`, `-bufsize`, `-pix_fmt nv12` |
 *
 * `-threads N` follows the encoder's options when a thread count is chosen (every family).
 * Keyframes every 2 seconds (`-g 2×fps`); HEVC is tagged `hvc1` so that players on every system
 * accept it.
 */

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

/** The preset of each family for draft, balanced, high and archive (see the table above). */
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

/** The encoder's own options: its speed preset and its variable-bitrate mode. */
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
 * The filter that brings the frames to BT.709 limited range in the encoder's pixel format: only a
 * label when they come in that format already (frames packed on the GPU are BT.709 limited
 * range; raw video carries no tags, and ffmpeg 8 takes untagged YUV for full range and squeezes
 * its levels to limited range again), the colour conversion for `rgba`, and a repacking for the
 * other YUV layout.
 */
function colourFilter(input: RawFrameFormat['pixelFormat'], output: YuvLayout): string[] {
  if (input === output) return ['-vf', 'setparams=range=tv:colorspace=bt709'];
  const from = input === 'rgba' ? '' : 'in_color_matrix=bt709:in_range=tv:';
  return ['-vf', `scale=${from}out_color_matrix=bt709:out_range=tv,format=${output}`];
}

/** The arguments (without the program) of an export. */
export function ffmpegExportArgs(options: FfmpegExportArguments): string[] {
  const { encoder, quality, frame } = options;
  const family = ffmpegEncoderFamily(encoder);
  const pixelFormat = encoderYuvLayout(encoder);
  const bitrate = videoBitrate(quality, frame.width, frame.height, frame.fps);
  return [
    ...['-hide_banner', '-nostats', '-loglevel', 'error', '-progress', 'pipe:2', '-y'],
    // Input 0: the mixed audio.
    ...['-f', 'f32le', '-ar', String(EXPORT_SAMPLE_RATE), '-ac', String(EXPORT_AUDIO_CHANNELS)],
    ...['-i', options.audioFile],
    // Input 1: the frames on standard input.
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
    ...(encoder.startsWith('hevc_') ? ['-tag:v', 'hvc1'] : []),
    ...['-c:a', 'aac', '-b:a', String(options.audioBitrate)],
    ...['-movflags', '+faststart', '-f', 'mp4', options.outputFile],
  ];
}

/**
 * Reads a block of `-progress` output (`frame=…`, `out_time_us=…`, `progress=continue|end`)
 * into the frames done so far; null when the block has no frame count.
 */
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
