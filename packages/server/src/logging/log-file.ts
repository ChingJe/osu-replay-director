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
 * failing, and a log that cannot be written must not make things worse. An entry identical to the
 * one before it is not written again; a line says how many times it came ("repeated N times"), so
 * that a loop of one failure cannot fill the file. When the oldest file cannot be rotated (on
 * Windows a file another program holds open cannot be renamed), the current file keeps growing
 * only up to {@link LOG_HARD_LIMIT_FACTOR} times its limit, and entries after that are dropped
 * until a rotation works; rotation is tried again after {@link ROTATE_RETRY_MS}.
 */

import * as nodeFs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { homeFolderHider, redact } from './redact.ts';

/** The most one file holds before it is rotated, bytes. */
export const LOG_MAX_FILE_BYTES = 5 * 1024 * 1024;
/** How many files are kept, the current one included. */
export const LOG_MAX_FILES = 5;
/** How long a file is kept after it was last written, ms. */
export const LOG_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
/** A file that cannot be rotated stops growing at this many times {@link LOG_MAX_FILE_BYTES}. */
export const LOG_HARD_LIMIT_FACTOR = 2;
/** After a rotation failed, how long before it is tried again, ms (a locked file is not hammered). */
export const ROTATE_RETRY_MS = 10_000;
/** After this many identical entries one after another, the count so far is written (so that a loop never goes unseen). */
export const MAX_SUPPRESSED_REPEATS = 1000;
/** The longest one entry may be, characters (a stack trace or a long message is cut). */
const MAX_ENTRY_CHARS = 8000;

export type LogLevel = 'info' | 'warn' | 'error';

/** The file operations the log uses (replaced in tests to make them fail). */
export type LogFs = Pick<
  typeof nodeFs,
  'appendFileSync' | 'mkdirSync' | 'readdirSync' | 'renameSync' | 'rmSync' | 'statSync'
>;

export interface LogFileOptions {
  /** The folder of the log files (Electron's `logs` folder). */
  folder: string;
  /** Overrides for tests. */
  maxFileBytes?: number;
  maxFiles?: number;
  maxAgeMs?: number;
  now?: () => number;
  fs?: LogFs;
  /** The user's home folder, written as `~` in every entry (default: this account's). */
  home?: string;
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
  readonly #fs: LogFs;
  readonly #hideHome: (text: string) => string;
  #size: number | null = null;
  /** The last entry written (its level and text) and how many identical ones after it were left out. */
  #last: string | null = null;
  #lastLevel: LogLevel = 'info';
  #repeats = 0;
  /** When the last rotation failed, ms; null when it did not. */
  #rotateFailedAt: number | null = null;

  constructor(options: LogFileOptions) {
    this.#folder = options.folder;
    this.#maxFileBytes = options.maxFileBytes ?? LOG_MAX_FILE_BYTES;
    this.#maxFiles = options.maxFiles ?? LOG_MAX_FILES;
    this.#maxAgeMs = options.maxAgeMs ?? LOG_MAX_AGE_MS;
    this.#now = options.now ?? Date.now;
    this.#fs = options.fs ?? nodeFs;
    this.#hideHome = homeFolderHider(options.home ?? os.homedir(), process.platform === 'win32');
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
   * on the lines after it. Secrets are taken out first, and the home folder is written as `~`.
   * An entry identical to the one before it is only counted.
   */
  write(level: LogLevel, message: string, detail?: unknown): void {
    try {
      const body = detail === undefined ? message : `${message}\n${describeFailure(detail)}`;
      const clean = this.#hideHome(redact(body));
      const text = clean.slice(0, MAX_ENTRY_CHARS).replace(/\n/g, '\n  ');
      const key = `${level}\n${text}`;
      if (key === this.#last) {
        this.#repeats++;
        if (this.#repeats >= MAX_SUPPRESSED_REPEATS) this.flush();
        return;
      }
      this.flush();
      this.#last = key;
      this.#lastLevel = level;
      this.#append(level, text);
    } catch {
      // The log never fails the application.
    }
  }

  /** Writes the count of identical entries that were left out, if any (when the application ends, and before another entry). */
  flush(): void {
    try {
      if (this.#repeats === 0 || this.#last === null) return;
      const count = this.#repeats;
      this.#repeats = 0;
      this.#append(this.#lastLevel, `(the entry above repeated ${count} more times)`);
    } catch {
      // The log never fails the application.
    }
  }

  #append(level: LogLevel, text: string): void {
    const line = `${new Date(this.#now()).toISOString()} ${level.toUpperCase().padEnd(5)} ${text}\n`;
    this.#fs.mkdirSync(this.#folder, { recursive: true });
    const bytes = Buffer.byteLength(line);
    if (this.#currentSize() > 0 && this.#currentSize() + bytes > this.#maxFileBytes) {
      this.#rotate();
      // A file that could not be moved on does not grow without end.
      if (this.#currentSize() + bytes > this.#maxFileBytes * LOG_HARD_LIMIT_FACTOR) return;
    }
    this.#fs.appendFileSync(this.#file(0), line);
    this.#size = this.#currentSize() + bytes;
  }

  #currentSize(): number {
    if (this.#size === null) {
      try {
        this.#size = this.#fs.statSync(this.#file(0)).size;
      } catch {
        this.#size = 0;
      }
    }
    return this.#size;
  }

  /**
   * The current file becomes `ord.1.log`; the others move on and the oldest goes. The size counts
   * as zero only when the current file really moved, so that a file that is locked is tried again
   * (after a pause) and is not written past the hard limit meanwhile. A failed step never throws:
   * the entry being written is not lost to it.
   */
  #rotate(): void {
    const now = this.#now();
    if (this.#rotateFailedAt !== null && now - this.#rotateFailedAt < ROTATE_RETRY_MS) return;
    try {
      this.#fs.rmSync(this.#file(this.#maxFiles - 1), { force: true });
    } catch {
      // The oldest file is held by someone; the move below may still work.
    }
    let moved = true;
    for (let index = this.#maxFiles - 2; index >= 0; index--) {
      try {
        this.#fs.renameSync(this.#file(index), this.#file(index + 1));
      } catch (error) {
        // A file that is not there needs no moving; any other failure leaves it where it was.
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT' && index === 0) moved = false;
      }
    }
    if (moved) {
      this.#size = 0;
      this.#rotateFailedAt = null;
    } else {
      this.#rotateFailedAt = now;
    }
  }

  /** Deletes the log files that were not written for the longest age kept, and any beyond the number kept. */
  prune(): void {
    try {
      const now = this.#now();
      for (const entry of this.#fs.readdirSync(this.#folder)) {
        const match = /^ord(?:\.(\d+))?\.log$/.exec(entry);
        if (match === null) continue;
        const file = path.join(this.#folder, entry);
        const index = match[1] === undefined ? 0 : Number(match[1]);
        const old = now - this.#fs.statSync(file).mtimeMs > this.#maxAgeMs;
        if (old || index >= this.#maxFiles) this.#fs.rmSync(file, { force: true });
      }
      this.#size = null;
    } catch {
      // No folder yet, or a file that is in use: nothing to tidy.
    }
  }
}
