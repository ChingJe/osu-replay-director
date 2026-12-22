/**
 * When the application cannot start: what it was, written to the log (the window is already
 * showing, so the person must be told, and the console is not read), then a message box and the
 * exit. The log is flushed first: `app.exit` ends the process without the usual `will-quit`.
 */

import { LinksUnconfirmed, OrdError } from '@ord/server';

/** The title of the message box. */
const START_FAILURE_TITLE = 'osu-replay-director could not start';

export interface StartFailureDeps {
  log: { error(message: string, error?: unknown): void; flush(): void };
  /** The folder of the log files. */
  logs: string;
  /** Ends the services started so far, as far as they are there; never rejects. */
  closeServices(): Promise<void>;
  /** Tells the person (a modal message box); null where there is nobody to tell (the command line, tests). */
  showError: ((title: string, message: string) => void) | null;
  exit(outcome: 'ok' | 'failed' | 'usage'): void;
}

const FOLDERS =
  'osu-replay-director could not open its folders. Check that the drive is connected, has free space and can be written to, then start the app again.';

/** Whether the file system gave `error`: Node names the call that failed only in such an error. */
function isFilesystemError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && 'syscall' in error && 'path' in error;
}

/** What went wrong for the person: the error's own message when it has one, and where the log is. */
function startFailureMessage(error: unknown, logs: string): string {
  const message = error instanceof Error ? error.message : String(error);
  return [
    ...(isFilesystemError(error) ? [FOLDERS] : []),
    message === '' ? 'An unknown error stopped the start.' : message,
    `The log files are in ${logs}`,
  ].join('\n\n');
}

export async function failStart(error: unknown, deps: StartFailureDeps): Promise<void> {
  const personQuit = error instanceof OrdError && error.code === 'CANCELLED';
  if (!personQuit) deps.log.error('Failed to start', error);
  try {
    await deps.closeServices();
  } catch {
    // Ending what was started is best effort: the message and the exit must still come.
  }
  try {
    deps.log.flush();
    if (!personQuit) deps.showError?.(START_FAILURE_TITLE, startFailureMessage(error, deps.logs));
  } finally {
    deps.exit(personQuit ? 'ok' : error instanceof LinksUnconfirmed ? 'usage' : 'failed');
  }
}
