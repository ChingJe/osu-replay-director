/**
 * The command line of an ffmpeg export. Pure, so that the arguments of every encoder and preset
 * are tested without ffmpeg.
 *
 * Inputs: the mixed audio as raw 32-bit float stereo at 48 kHz from a temporary file, and the
 * frames as raw video on standard input. Output: MP4 with BT.709 colour (limited range, 4:2:0),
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
 * Keyframes every 2 seconds (`-g 2×fps`); HEVC is tagged `hvc1` so that players on every system
 * accept it.
 */

import type { FfmpegVideoEncoder, QualityPreset, RawFrameFormat } from '@ord/core';

export interface FfmpegExportArguments {
  encoder: FfmpegVideoEncoder;
  quality: QualityPreset;
  frame: RawFrameFormat;
  /** The raw audio file (absolute). */
  audioFile: string;
  /** Bits per second, one of `AAC_BITRATES`. */
  audioBitrate: number;
  /** The temporary output file (absolute; written as MP4 whatever its extension). */
  outputFile: string;
}

/** The arguments (without the program) of an export. */
export function ffmpegExportArgs(options: FfmpegExportArguments): string[] {
  void options;
  throw new Error('not implemented');
}

/**
 * Reads a block of `-progress` output (`frame=…`, `out_time_us=…`, `progress=continue|end`)
 * into the frames done so far; null when the block has no frame count.
 */
export function parseFfmpegProgress(block: string): { frame: number; end: boolean } | null {
  void block;
  throw new Error('not implemented');
}
