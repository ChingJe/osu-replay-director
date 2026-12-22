/**
 * The files of the export being rendered: the video (`OutputFile`), and for an ffmpeg export the
 * raw audio in the temporary folder and the ffmpeg process that reads it with the frames. The
 * queue owns one at a time; the worker's writes come through it.
 */

import { mkdir, open, rm } from 'node:fs/promises';
import type { FileHandle } from 'node:fs/promises';
import path from 'node:path';
import { rawFrameBytes } from '@ord/core';
import type { ExportJob, ProfileSide, RawFrameFormat } from '@ord/core';
import { OrdError } from '../errors.ts';
import { filesystemFailure } from '../fs/failures.ts';
import { FfmpegEncoder } from '../ffmpeg/encoder.ts';
import type { OutputFile } from './output-file.ts';
import { MainProfile } from './profile.ts';

/** Raw audio of an ffmpeg export: 32-bit float, stereo, 48 kHz. */
const AUDIO_EXTENSION = '.f32';

/** The temporary audio file of job `id` in `tempFolder`. */
export function audioFileOf(tempFolder: string, id: string): string {
  return path.join(tempFolder, id + AUDIO_EXTENSION);
}

async function writeFully(handle: FileHandle, position: number, data: Uint8Array): Promise<void> {
  let written = 0;
  while (written < data.length) {
    const result = await handle.write(data, written, data.length - written, position + written);
    written += result.bytesWritten;
  }
}

/** The message for the user when a write fails (no paths). */
export function writeFailure(error: unknown): OrdError {
  if (error instanceof OrdError) return error;
  return (
    filesystemFailure(error, 'the video could not be written', 'write') ??
    new OrdError('INTERNAL', 'The video could not be written.', error)
  );
}

export class ActiveJob {
  readonly id: string;
  readonly job: ExportJob;
  readonly output: OutputFile;
  readonly audioFile: string;
  private audio: FileHandle | null = null;
  private encoder: FfmpegEncoder | null = null;
  private format: RawFrameFormat | null = null;
  private readonly warn: (message: string, error: unknown) => void;
  /** Only in the measuring mode. */
  private readonly profile: MainProfile | null;
  /** What the render window reported of its side (measuring mode). */
  renderProfile: ProfileSide | null = null;

  constructor(
    id: string,
    job: ExportJob,
    output: OutputFile,
    tempFolder: string,
    warn: (message: string, error: unknown) => void,
    profile = false,
  ) {
    this.profile = profile ? new MainProfile() : null;
    this.id = id;
    this.job = job;
    this.output = output;
    this.audioFile = audioFileOf(tempFolder, id);
    this.warn = warn;
  }

  private get usesFfmpeg(): boolean {
    return this.job.video.encoder.kind === 'ffmpeg';
  }

  async writeFile(position: number, data: Uint8Array): Promise<void> {
    if (this.usesFfmpeg) {
      throw new OrdError('BAD_REQUEST', 'This export is encoded by ffmpeg.');
    }
    await this.output.writeAt(position, data);
  }

  /** Empties the video written so far (the built-in encoder starts its file again). */
  async restartFile(): Promise<void> {
    if (this.usesFfmpeg) {
      throw new OrdError('BAD_REQUEST', 'This export is encoded by ffmpeg.');
    }
    await this.output.restart();
  }

  async writeAudio(position: number, data: Uint8Array): Promise<void> {
    if (!this.usesFfmpeg || this.encoder) {
      throw new OrdError('BAD_REQUEST', 'This export takes no more audio.');
    }
    if (!this.audio) {
      await mkdir(path.dirname(this.audioFile), { recursive: true });
      this.audio = await open(this.audioFile, 'w');
    }
    await writeFully(this.audio, position, data);
  }

  /**
   * Starts ffmpeg on `executable` with the audio written so far and frames in `format`;
   * `threads` is the encoder's thread count (0: ffmpeg's own choice).
   */
  async startFfmpeg(executable: string, format: RawFrameFormat, threads = 0): Promise<void> {
    const { video } = this.job;
    if (video.encoder.kind !== 'ffmpeg' || this.encoder) {
      throw new OrdError('BAD_REQUEST', 'ffmpeg cannot be started for this export.');
    }
    if (
      format.width !== video.width ||
      format.height !== video.height ||
      format.fps !== video.fps
    ) {
      throw new OrdError('BAD_REQUEST', 'The frames do not match the export’s size and rate.');
    }
    // ffmpeg reads the audio file from the start: an export without sound still has one.
    if (!this.audio) {
      await mkdir(path.dirname(this.audioFile), { recursive: true });
      this.audio = await open(this.audioFile, 'w');
    }
    await this.audio.close();
    this.audio = null;
    this.format = format;
    this.encoder = await FfmpegEncoder.start({
      executable,
      encoder: video.encoder.encoder,
      quality: video.quality,
      frame: format,
      audioFile: this.audioFile,
      audioBitrate: video.encoder.audioBitrate,
      threads,
      outputFile: this.output.partPath,
    });
  }

  /** `sentAt`: when the render window made the call (measuring mode only). */
  async writeFrames(data: Uint8Array, sentAt?: number): Promise<void> {
    if (!this.encoder || !this.format) {
      throw new OrdError('BAD_REQUEST', 'ffmpeg has not been started.');
    }
    const frameBytes = rawFrameBytes(this.format);
    if (data.length === 0 || data.length % frameBytes !== 0) {
      throw new OrdError('BAD_REQUEST', 'The data is not a whole number of frames.');
    }
    const { encoder } = this;
    if (!this.profile) {
      await encoder.write(data);
      return;
    }
    await this.profile.measureWrite(sentAt, data.length / frameBytes, data.length, () =>
      encoder.write(data),
    );
  }

  /** What the main process recorded (measuring mode); null without. Stops the recording. */
  finishProfile(): ProfileSide | null {
    return this.profile?.finish() ?? null;
  }

  /** Completes the video (ffmpeg's or the muxer's) and names it; resolves to its size. */
  async finish(): Promise<number> {
    if (this.usesFfmpeg) {
      if (!this.encoder) throw new OrdError('BAD_REQUEST', 'ffmpeg has not been started.');
      await this.encoder.finish();
    }
    const bytes = await this.output.finish();
    // The video is complete: audio that cannot be deleted (a scanner holding it) is only a
    // leftover in the temporary folder, which "Clear temporary files" deletes later.
    await this.removeAudio().catch((error: unknown) =>
      this.warn('The temporary audio of an export could not be deleted.', error),
    );
    return bytes;
  }

  /** Stops ffmpeg at once (cancelling); the files stay until {@link abort}. */
  async stopEncoder(): Promise<void> {
    await this.encoder?.cancel();
  }

  /**
   * Stops everything and deletes the partial files, except the video's with `keepVideo`; never
   * rejects. Resolves to which of the files are left.
   */
  async abort(keepVideo = false): Promise<{ partLeft: boolean; audioLeft: boolean }> {
    this.profile?.dispose();
    await this.encoder?.cancel().catch(() => {});
    const partLeft =
      keepVideo ||
      (await this.output.abort().then(
        () => false,
        () => true,
      ));
    const audioLeft = await this.removeAudio().then(
      () => false,
      () => true,
    );
    return { partLeft, audioLeft };
  }

  private async removeAudio(): Promise<void> {
    const audio = this.audio;
    this.audio = null;
    await audio?.close().catch(() => {});
    await rm(this.audioFile, { force: true });
  }
}
