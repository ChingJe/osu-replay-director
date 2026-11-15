/**
 * The application's log: a text file in a folder of its own that keeps what went wrong (the
 * errors and warnings the user was shown, uncaught exceptions, files that could not be read), so
 * that a report can come with it. It stays on this computer; nothing sends it anywhere.
 *
 * The newest lines are in `ord.log`. When it would pass {@link LOG_MAX_FILE_BYTES} it becomes
 * `ord.1.log` (the older ones move on, the oldest of {@link LOG_MAX_FILES} files is deleted), and
 * files not written for {@link LOG_MAX_AGE_MS} are deleted when the application starts, so that
 * the folder never holds more than about 25 MB and nobody has to tidy it.
 *
 * Writing is synchronous and never throws: the log must still work while the application is
 * failing, and a log that cannot be written must not make things worse.
 */

import { appendFileSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { redact } from './redact.ts';

/** The most one file holds before it is rotated, bytes. */
export const LOG_MAX_FILE_BYTES = 5 * 1024 * 1024;
/** How many files are kept, the current one included. */
export const LOG_MAX_FILES = 5;
/** How long a file is kept after it was last written, ms. */
export const LOG_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
/** The longest one entry may be, characters (a stack trace or a long message is cut). */
const MAX_ENTRY_CHARS = 8000;

export type LogLevel = 'info' | 'warn' | 'error';

export interface LogFileOptions {
  /** The folder of the log files (Electron's `logs` folder). */
  folder: string;
  /** Overrides for tests. */
  maxFileBytes?: number;
  maxFiles?: number;
  maxAgeMs?: number;
  now?: () => number;
}

/** What a failure says: its name and message, its stack, and what caused it. */
export function describeFailure(error: unknown): string {
  const lines: string[] = [];
  let current: unknown = error;
  // A cause chain is short; the limit only guards against a cycle.
  for (let depth = 0; depth < 5 && current !== undefined && current !== null; depth++) {
    const text =
      current instanceof Error
        ? (current.stack ?? `${current.name}: ${current.message}`)
        : String(current);
    lines.push(depth === 0 ? text : `Caused by: ${text}`);
    current = current instanceof Error ? current.cause : undefined;
  }
  return lines.join('\n');
}

export class LogFile {
  readonly #folder: string;
  readonly #maxFileBytes: number;
  readonly #maxFiles: number;
  readonly #maxAgeMs: number;
  readonly #now: () => number;
  #size: number | null = null;

  constructor(options: LogFileOptions) {
    this.#folder = options.folder;
    this.#maxFileBytes = options.maxFileBytes ?? LOG_MAX_FILE_BYTES;
    this.#maxFiles = options.maxFiles ?? LOG_MAX_FILES;
    this.#maxAgeMs = options.maxAgeMs ?? LOG_MAX_AGE_MS;
    this.#now = options.now ?? Date.now;
  }

  /** The folder the files are in. */
  get folder(): string {
    return this.#folder;
  }

  /** The path of the file numbered `index` (0 is the current one). */
  #file(index: number): string {
    return path.join(this.#folder, index === 0 ? 'ord.log' : `ord.${index}.log`);
  }

  /**
   * Writes one entry: the time, the level, `message` and, when given, `detail` (an error or text)
   * on the lines after it. Secrets are taken out first.
   */
  write(level: LogLevel, message: string, detail?: unknown): void {
    try {
      const body = detail === undefined ? message : `${message}\n${describeFailure(detail)}`;
      const text = redact(body).slice(0, MAX_ENTRY_CHARS).replace(/\n/g, '\n  ');
      const line = `${new Date(this.#now()).toISOString()} ${level.toUpperCase().padEnd(5)} ${text}\n`;
      mkdirSync(this.#folder, { recursive: true });
      const bytes = Buffer.byteLength(line);
      if (this.#currentSize() > 0 && this.#currentSize() + bytes > this.#maxFileBytes)
        this.#rotate();
      appendFileSync(this.#file(0), line);
      this.#size = this.#currentSize() + bytes;
    } catch {
      // The log never fails the application.
    }
  }

  #currentSize(): number {
    if (this.#size === null) {
      try {
        this.#size = statSync(this.#file(0)).size;
      } catch {
        this.#size = 0;
      }
    }
    return this.#size;
  }

  /** The current file becomes `ord.1.log`; the others move on and the oldest goes. */
  #rotate(): void {
    rmSync(this.#file(this.#maxFiles - 1), { force: true });
    for (let index = this.#maxFiles - 2; index >= 0; index--) {
      try {
        renameSync(this.#file(index), this.#file(index + 1));
      } catch {
        // That file is not there.
      }
    }
    this.#size = 0;
  }

  /** Deletes the log files that were not written for the longest age kept, and any beyond the number kept. */
  prune(): void {
    try {
      const now = this.#now();
      for (const entry of readdirSync(this.#folder)) {
        const match = /^ord(?:\.(\d+))?\.log$/.exec(entry);
        if (match === null) continue;
        const file = path.join(this.#folder, entry);
        const index = match[1] === undefined ? 0 : Number(match[1]);
        const old = now - statSync(file).mtimeMs > this.#maxAgeMs;
        if (old || index >= this.#maxFiles) rmSync(file, { force: true });
      }
      this.#size = null;
    } catch {
      // No folder yet, or a file that is in use: nothing to tidy.
    }
  }
}
