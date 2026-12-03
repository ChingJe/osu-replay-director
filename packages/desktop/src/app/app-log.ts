/**
 * The application's log in the main process: Electron's `logs` folder, written through
 * `LogFile` (rotation, secrets removed), beside the console. Warnings and errors go to the file;
 * plain information stays on the console, which keeps the file to what a report needs, except
 * what `note` writes: one line per step of an export, so that a report of a video that never
 * came out shows how far it got.
 *
 * The log records what the user is shown and what nobody caught: the services' failures, the
 * requests of the page that failed (the channel and the error's code and message, never the
 * request itself, which may name an account or hold a credential), exceptions and unhandled
 * rejections of the main process, and a page that crashed. It never records the content of the
 * osu! configuration files or anything of the osu! account; file paths are fine.
 */

import { mkdirSync } from 'node:fs';
import { LogFile } from '@ord/server';
import type { LogLevel } from '@ord/server';

export interface AppLog {
  /** The folder of the files (for "Open logs folder"). */
  readonly folder: string;
  write(level: LogLevel, message: string, detail?: unknown): void;
  /** Writes the count of repeated entries still waiting (when the application ends). */
  flush(): void;
  info(message: string): void;
  /** Writes `message` to the file as information, and to the console. */
  note(message: string): void;
  warn(message: string, error?: unknown): void;
  error(message: string, error?: unknown): void;
}

/** Where the console output goes (the process's own console by default). */
type ConsoleSink = Pick<Console, 'log' | 'warn' | 'error'>;

/** The log in `folder`, with the files older than the longest age kept deleted. */
export function createAppLog(folder: string, sink: ConsoleSink = console): AppLog {
  const file = new LogFile({ folder });
  try {
    // So that "Open logs folder" has a folder to open before anything was written.
    mkdirSync(folder, { recursive: true });
  } catch {
    // The log is then written nowhere; the application does not depend on it.
  }
  file.prune();
  const detail = (error: unknown): unknown[] => (error === undefined ? [] : [error]);
  return {
    folder,
    write: (level, message, more) => file.write(level, message, more),
    flush: () => file.flush(),
    info: (message) => sink.log(message),
    note(message) {
      sink.log(message);
      file.write('info', message);
    },
    warn(message, error) {
      sink.warn(message, ...detail(error));
      file.write('warn', message, error);
    },
    error(message, error) {
      sink.error(message, ...detail(error));
      file.write('error', message, error);
    },
  };
}

/** The parts of Node's `process` the log listens to. */
interface ProcessEvents {
  on(event: 'uncaughtExceptionMonitor', listener: (error: Error, origin: string) => void): unknown;
  on(event: 'unhandledRejection', listener: (reason: unknown) => void): unknown;
}

/**
 * Logs what the main process does not catch. An exception still ends the process as it would
 * (the monitor only looks); an unhandled rejection is logged and, as before, does not stop it.
 */
export function logUncaught(log: AppLog, target: ProcessEvents = process): void {
  target.on('uncaughtExceptionMonitor', (error, origin) =>
    log.error(`Uncaught exception in the main process (${origin}).`, error),
  );
  target.on('unhandledRejection', (reason) =>
    log.error('Unhandled promise rejection in the main process.', reason),
  );
}

/** The parts of Electron's `app` that tell a page's process ended badly. */
interface AppEvents {
  on(
    event: 'render-process-gone',
    listener: (
      event: unknown,
      contents: unknown,
      details: { reason: string; exitCode: number },
    ) => void,
  ): unknown;
}

/** Logs a page whose process crashed or was killed (a normal exit is not logged). */
export function logPageCrashes(log: AppLog, target: AppEvents): void {
  target.on('render-process-gone', (_event, _contents, details) => {
    if (details.reason === 'clean-exit') return;
    log.error(`A page stopped (${details.reason}, exit code ${details.exitCode}).`);
  });
}
