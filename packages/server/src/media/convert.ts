/**
 * Runs one conversion with the user's ffmpeg (arguments from `convert-args.ts`): the program is
 * started without a shell, its `-progress` output on standard output tells how much of the
 * input's length is done, and what it says on standard error is kept for the message of a
 * failure (with every path in it removed: the message is shown to the user). Cancelling ends
 * the whole process tree and removes the output.
 */

import { spawn } from 'node:child_process';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import { OrdError } from '../errors.ts';
import { withoutPaths } from '../ffmpeg/encoder.ts';
import { killProcessTree } from '../ffmpeg/kill.ts';

export interface ConvertRun {
  /** The ffmpeg executable (absolute). */
  executable: string;
  /** Arguments put before ffmpeg's, for an executable that is an interpreter running a script (tests). */
  executableArgs?: readonly string[];
  args: readonly string[];
  /** The file ffmpeg writes (removed when the run does not succeed). */
  output: string;
  /** The input's file, which the message of a failure does not name. */
  input: string;
  /** How long the input plays, ms; null when it is not known (then there is no ratio). */
  durationMs: number | null;
  signal: AbortSignal;
  /** How much is done, 0 to 1 (null when it cannot be told); at most four times a second. */
  progress(ratio: number | null): void;
}

const PROGRESS_INTERVAL_MS = 250;
/** How many of ffmpeg's last lines a failure's message carries, and at most how long it is. */
const ERROR_LINES = 4;
const ERROR_LENGTH = 500;

/** How far `-progress` lines say ffmpeg is: the time of the output in µs, or null for a block without one. */
export function outputTimeUs(block: string): number | null {
  let found: number | null = null;
  for (const line of block.split(/\r?\n/)) {
    const match =
      /^out_time_us=(-?\d+)$/.exec(line.trim()) ?? /^out_time_ms=(-?\d+)$/.exec(line.trim());
    if (match?.[1] !== undefined) found = Number(match[1]);
  }
  return found;
}

/**
 * Runs ffmpeg until it ends. Resolves when it exited with 0; rejects with CANCELLED after the
 * signal was aborted, with UNSUPPORTED_TYPE and what ffmpeg said when it failed, and with
 * FFMPEG_UNAVAILABLE when it cannot be started. The output is removed on any rejection.
 */
export function runConversion(run: ConvertRun): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const removeOutput = () => rm(run.output, { force: true }).catch(() => undefined);
    if (run.signal.aborted) {
      reject(new OrdError('CANCELLED', 'The import was cancelled.'));
      return;
    }
    const child = spawn(run.executable, [...(run.executableArgs ?? []), ...run.args], {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    const messages: string[] = [];
    let block: string[] = [];
    let lastReported = Number.NEGATIVE_INFINITY;
    let settled = false;
    const settle = (action: () => void) => {
      if (settled) return;
      settled = true;
      run.signal.removeEventListener('abort', onAbort);
      action();
    };
    function onAbort() {
      killProcessTree(child);
    }
    run.signal.addEventListener('abort', onAbort, { once: true });

    child.stdout.setEncoding('utf8');
    let outRest = '';
    child.stdout.on('data', (text: string) => {
      const lines = (outRest + text).split(/\r?\n/);
      outRest = lines.pop() ?? '';
      for (const line of lines) {
        block.push(line);
        if (!line.startsWith('progress=')) continue;
        const time = outputTimeUs(block.join('\n'));
        block = [];
        const now = performance.now();
        if (time === null || now - lastReported < PROGRESS_INTERVAL_MS) continue;
        lastReported = now;
        run.progress(
          run.durationMs === null || run.durationMs <= 0
            ? null
            : Math.max(0, Math.min(1, time / 1000 / run.durationMs)),
        );
      }
    });
    child.stderr.setEncoding('utf8');
    let errRest = '';
    child.stderr.on('data', (text: string) => {
      const lines = (errRest + text).split(/\r?\n/);
      errRest = lines.pop() ?? '';
      for (const line of lines) {
        if (line.trim() === '') continue;
        messages.push(line.trim());
        if (messages.length > ERROR_LINES * 4) messages.shift();
      }
    });
    child.once('error', (error) => {
      const code = (error as NodeJS.ErrnoException).code;
      const reason = typeof code === 'string' && /^[A-Z0-9_]+$/.test(code) ? ` (${code})` : '';
      void removeOutput().then(() =>
        settle(() =>
          reject(new OrdError('FFMPEG_UNAVAILABLE', `ffmpeg could not be started${reason}.`)),
        ),
      );
    });
    child.once('close', (code) => {
      if (errRest.trim() !== '') messages.push(errRest.trim());
      if (run.signal.aborted) {
        void removeOutput().then(() =>
          settle(() => reject(new OrdError('CANCELLED', 'The import was cancelled.'))),
        );
        return;
      }
      if (code === 0) {
        run.progress(1);
        settle(resolve);
        return;
      }
      const known = [
        run.output,
        run.input,
        run.executable,
        path.dirname(run.output),
        path.dirname(run.input),
      ];
      const details = messages
        .slice(-ERROR_LINES)
        .map((line) => withoutPaths(line, known))
        .join('\n');
      const message = `ffmpeg could not convert the file.${details === '' ? '' : `\n${details}`}`;
      void removeOutput().then(() =>
        settle(() =>
          reject(
            new OrdError(
              'UNSUPPORTED_TYPE',
              message.length > ERROR_LENGTH ? `${message.slice(0, ERROR_LENGTH - 1)}…` : message,
            ),
          ),
        ),
      );
    });
  });
}
