// Warnings, errors and `note` go to the file; plain information stays on the console. Never log a
// request itself, the content of the osu! configuration files or anything of the osu! account.

import { mkdirSync } from 'node:fs';
import { LogFile } from '@ord/server';
import type { LogLevel } from '@ord/server';

export interface AppLog {
  readonly folder: string;
  write(level: LogLevel, message: string, detail?: unknown): void;
  flush(): void;
  info(message: string): void;
  note(message: string): void;
  warn(message: string, error?: unknown): void;
  error(message: string, error?: unknown): void;
}

type ConsoleSink = Pick<Console, 'log' | 'warn' | 'error'>;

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

export function logPageCrashes(log: AppLog, target: AppEvents): void {
  target.on('render-process-gone', (_event, _contents, details) => {
    if (details.reason === 'clean-exit') return;
    log.error(`A page stopped (${details.reason}, exit code ${details.exitCode}).`);
  });
}
