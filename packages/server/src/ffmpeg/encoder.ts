/**
 * One running ffmpeg export: the process started with `ffmpegExportArgs`, fed raw frames on its
 * standard input with back-pressure (a write resolves once the pipe has taken the bytes), and
 * watched for progress and errors. Cancelling kills the process (and its child processes on
 * Windows) and deletes the output; so does a crash, which rejects the pending write or `finish`
 * with an `OrdError` ENCODER_UNAVAILABLE carrying the last lines ffmpeg printed (paths removed).
 */

import type { FfmpegExportArguments } from './args.ts';

export interface FfmpegEncoderOptions extends FfmpegExportArguments {
  /** The ffmpeg executable (absolute). */
  executable: string;
  /** Frames ffmpeg has encoded so far (from `-progress`), at most 4 times a second. */
  onProgress?: (frame: number) => void;
}

export class FfmpegEncoder {
  /** Starts ffmpeg. Rejects with ENCODER_UNAVAILABLE when it does not start. */
  static start(options: FfmpegEncoderOptions): Promise<FfmpegEncoder> {
    void options;
    return Promise.reject(new Error('not implemented'));
  }

  /** Writes whole frames (a multiple of `rawFrameBytes(format)`); resolves when taken. */
  write(frames: Uint8Array): Promise<void> {
    void frames;
    return Promise.reject(new Error('not implemented'));
  }

  /** Closes the input and waits for ffmpeg to finish the file. */
  finish(): Promise<void> {
    return Promise.reject(new Error('not implemented'));
  }

  /** Kills ffmpeg and deletes its output; safe to call at any time, more than once. */
  cancel(): Promise<void> {
    return Promise.reject(new Error('not implemented'));
  }
}
