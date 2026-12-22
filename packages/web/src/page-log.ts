/**
 * Sends what went wrong in this page to the application's log file (through the main process,
 * which cleans secrets out and rotates the files): the errors and warnings shown to the user, and
 * the exceptions and rejected promises nothing caught. A failing log never shows anything itself,
 * or the page would report its own report.
 */

import { call } from './ipc.ts';

/** The longest message or detail sent, characters. */
const MAX_TEXT = 8000;

/** Writes `message` (and `detail`) to the log; never throws and waits for nothing. */
export function logToApp(level: 'warn' | 'error', message: string, detail?: unknown): void {
  const own = (value: unknown): string =>
    value instanceof Error ? (value.stack ?? `${value.name}: ${value.message}`) : String(value);
  const text = (value: unknown): string => {
    let whole = own(value);
    let cause = value instanceof Error ? value.cause : undefined;
    while (cause !== undefined && whole.length < MAX_TEXT) {
      whole += `\nCaused by: ${own(cause)}`;
      cause = cause instanceof Error ? cause.cause : undefined;
    }
    return whole.slice(0, MAX_TEXT);
  };
  try {
    call('app.log', {
      level,
      message: text(message),
      detail: detail === undefined ? null : text(detail),
    }).catch(() => {});
  } catch {
    // No bridge (a plain browser, a test): there is no log to write to.
  }
}

/** The parts of `window` the global handlers need. */
interface ErrorTarget {
  addEventListener(type: 'error', listener: (event: ErrorEvent) => void): void;
  addEventListener(
    type: 'unhandledrejection',
    listener: (event: PromiseRejectionEvent) => void,
  ): void;
}

/** Logs the exceptions and the rejections of this page that nothing handled. */
export function logUncaughtErrors(target: ErrorTarget = window): void {
  target.addEventListener('error', (event) => {
    // A script or resource that failed to load has no `error` of its own.
    const where = event.filename === '' ? '' : ` (${event.filename}:${event.lineno})`;
    logToApp('error', `Uncaught exception in a page: ${event.message}${where}`, event.error);
  });
  target.addEventListener('unhandledrejection', (event) => {
    logToApp('error', 'Unhandled promise rejection in a page.', event.reason);
  });
}
