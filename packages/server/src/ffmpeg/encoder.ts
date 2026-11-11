/**
 * One running ffmpeg export: the process started with `ffmpegExportArgs`, fed raw frames on its
 * standard input with back-pressure (a write resolves once the pipe has taken the bytes), and
 * watched for progress and errors. Cancelling kills the process (and its child processes on
 * Windows) and deletes the output; so does a crash, which rejects the pending write or `finish`
 * with an `OrdError` ENCODER_UNAVAILABLE carrying the last lines ffmpeg printed (paths removed).
 */

import { spawn } from 'node:child_process';
import type { ChildProcessByStdio } from 'node:child_process';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import type { Readable, Writable } from 'node:stream';
import { rawFrameBytes } from '@ord/core';
import { OrdError } from '../errors.ts';
import type { FfmpegExportArguments } from './args.ts';
import { ffmpegExportArgs, parseFfmpegProgress } from './args.ts';
import { killProcessTree } from './kill.ts';

export interface FfmpegEncoderOptions extends FfmpegExportArguments {
  /** The ffmpeg executable (absolute). */
  executable: string;
  /**
   * Arguments put before ffmpeg's, for an executable that is an interpreter running a script
   * (the tests' stand-in for ffmpeg, which works on every system); none for ffmpeg itself.
   */
  executableArgs?: readonly string[];
  /** Frames ffmpeg has encoded so far (from `-progress`), at most 4 times a second. */
  onProgress?: (frame: number) => void;
}

const PROGRESS_INTERVAL_MS = 250;
/** How many of ffmpeg's last lines an error message carries, and at most how long it is. */
const ERROR_LINES = 5;
const ERROR_LENGTH = 600;

type FfmpegProcess = ChildProcessByStdio<Writable, null, Readable>;

/** Replaces the paths in a line of ffmpeg's output by `<path>` (messages are shown to the user). */
export function withoutPaths(line: string, known: readonly string[]): string {
  let text = line;
  for (const file of [...known].sort((a, b) => b.length - a.length)) {
    if (file !== '') text = text.split(file).join('<path>');
  }
  return text
    .replace(/(^|[\s'"(=,:])(?:[A-Za-z]:)?[\\/][^\s'",)]*[\\/][^\s'",)]*/g, '$1<path>')
    .replace(/\\\\[^\s'",)]+/g, '<path>');
}

export class FfmpegEncoder {
  readonly #child: FfmpegProcess;
  readonly #options: FfmpegEncoderOptions;
  readonly #frameBytes: number;
  /** Resolves with the exit code once the process has ended and its output is closed. */
  readonly #closed: Promise<number | null>;
  /** Lines ffmpeg printed that are not progress, the latest last. */
  readonly #messages: string[] = [];
  #pendingProgress: string[] = [];
  #stderrRest = '';
  #lastProgressAt = Number.NEGATIVE_INFINITY;
  #finishing = false;
  #cancelled: Promise<void> | null = null;
  /** Set once ffmpeg failed: what every later call rejects with. */
  #failure: OrdError | null = null;
  /** Whether the process has ended (its `close` event came). */
  #exited = false;
  /**
   * Settles the writes waiting for the pipe with `false` when ffmpeg ends first. Each is removed
   * once its write settles, so that nothing that lives as long as the process holds a frame: a
   * reaction on `#closed` per write would keep every frame written until ffmpeg exits.
   */
  readonly #stopWaiting = new Set<() => void>();

  private constructor(child: FfmpegProcess, options: FfmpegEncoderOptions) {
    this.#child = child;
    this.#options = options;
    this.#frameBytes = rawFrameBytes(options.frame);
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (text: string) => this.#readStderr(text));
    // Writes after ffmpeg has gone fail with EPIPE, and a failed kill is an `error` event; the
    // exit tells what happened, and an unhandled `error` event would throw.
    child.stdin.on('error', () => {});
    child.on('error', () => {});
    this.#closed = new Promise((resolve) => {
      child.on('close', (code) => {
        this.#exited = true;
        for (const stop of this.#stopWaiting) stop();
        this.#readStderr('\n');
        if (this.#cancelled !== null || (this.#finishing && code === 0)) {
          resolve(code);
          return;
        }
        this.#fail(code);
        void this.#deleteOutput().then(() => resolve(code));
      });
    });
  }

  /**
   * Starts ffmpeg. Rejects with ENCODER_UNAVAILABLE when it does not start; the error names the
   * reason (`ENOENT`, `EACCES`, …) but not the executable, and carries no cause, since the
   * system's message holds the path.
   */
  static start(options: FfmpegEncoderOptions): Promise<FfmpegEncoder> {
    return new Promise((resolve, reject) => {
      const notStarted = (error: unknown) => {
        const code = (error as NodeJS.ErrnoException | null)?.code;
        const reason = typeof code === 'string' && /^[A-Z0-9_]+$/.test(code) ? ` (${code})` : '';
        reject(new OrdError('ENCODER_UNAVAILABLE', `ffmpeg could not be started${reason}.`));
      };
      let child: FfmpegProcess;
      try {
        child = spawn(
          options.executable,
          [...(options.executableArgs ?? []), ...ffmpegExportArgs(options)],
          { stdio: ['pipe', 'ignore', 'pipe'], windowsHide: true },
        );
      } catch (error) {
        notStarted(error);
        return;
      }
      child.once('error', notStarted);
      child.once('spawn', () => resolve(new FfmpegEncoder(child, options)));
    });
  }

  /**
   * Writes whole frames (a multiple of `rawFrameBytes(format)`); resolves when taken. Calls may
   * overlap, and their frames reach ffmpeg in the order of the calls because the first
   * `stdin.write` happens synchronously, with no `await` before it: keep it so (the render window
   * has several calls on their way and relies on the order).
   */
  async write(frames: Uint8Array): Promise<void> {
    if (frames.byteLength % this.#frameBytes !== 0) {
      throw new OrdError('BAD_REQUEST', 'The frames are not whole frames of the video.');
    }
    this.#checkOpen();
    const stdin = this.#child.stdin;
    // The callback runs once the bytes are in the pipe, so a slow ffmpeg holds the next frame back.
    let stop = () => {};
    const ok = await new Promise<boolean>((resolve) => {
      if (this.#exited) {
        resolve(false);
        return;
      }
      stop = () => resolve(false);
      this.#stopWaiting.add(stop);
      stdin.write(frames, (error) => resolve(!error));
    });
    this.#stopWaiting.delete(stop);
    if (!ok) {
      await this.#closed;
      this.#checkOpen();
      throw this.#failure ?? new OrdError('ENCODER_UNAVAILABLE', 'ffmpeg stopped unexpectedly.');
    }
  }

  /** Closes the input and waits for ffmpeg to finish the file. */
  async finish(): Promise<void> {
    this.#checkOpen();
    this.#finishing = true;
    this.#child.stdin.end();
    await this.#closed;
    if (this.#failure) throw this.#failure;
    if (this.#cancelled !== null) throw new OrdError('CANCELLED', 'The export was cancelled.');
  }

  /** Kills ffmpeg and deletes its output; safe to call at any time, more than once. */
  cancel(): Promise<void> {
    this.#cancelled ??= (async () => {
      killProcessTree(this.#child);
      await this.#closed;
      await this.#deleteOutput();
    })();
    return this.#cancelled;
  }

  #checkOpen(): void {
    if (this.#cancelled !== null) throw new OrdError('CANCELLED', 'The export was cancelled.');
    if (this.#failure) throw this.#failure;
  }

  async #deleteOutput(): Promise<void> {
    await rm(this.#options.outputFile, { force: true }).catch(() => {});
  }

  #fail(code: number | null): void {
    const known = [
      this.#options.outputFile,
      this.#options.audioFile,
      this.#options.executable,
      path.dirname(this.#options.outputFile),
      path.dirname(this.#options.audioFile),
    ];
    const details = this.#messages
      .slice(-ERROR_LINES)
      .map((line) => withoutPaths(line, known))
      .join('\n');
    const reason =
      code === 0 ? 'ffmpeg ended before the video was complete.' : 'ffmpeg stopped unexpectedly.';
    const message = details === '' ? reason : `${reason}\n${details}`;
    this.#failure = new OrdError(
      'ENCODER_UNAVAILABLE',
      message.length > ERROR_LENGTH ? `${message.slice(0, ERROR_LENGTH - 1)}…` : message,
    );
  }

  #readStderr(text: string): void {
    const lines = (this.#stderrRest + text).split(/\r?\n/);
    this.#stderrRest = lines.pop() ?? '';
    for (const line of lines) {
      if (/^[a-z0-9_]+=/.test(line)) {
        this.#pendingProgress.push(line);
        if (line.startsWith('progress=')) this.#progressBlock();
      } else if (line.trim() !== '') {
        this.#messages.push(line.trim());
        if (this.#messages.length > ERROR_LINES * 4) this.#messages.shift();
      }
    }
  }

  #progressBlock(): void {
    const progress = parseFfmpegProgress(this.#pendingProgress.join('\n'));
    this.#pendingProgress = [];
    if (!progress || !this.#options.onProgress) return;
    const now = performance.now();
    if (!progress.end && now - this.#lastProgressAt < PROGRESS_INTERVAL_MS) return;
    this.#lastProgressAt = now;
    this.#options.onProgress(progress.frame);
  }
}
