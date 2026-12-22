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
  logs: string;
  /** Ends the services started so far, as far as they are there; never rejects. */
  closeServices(): Promise<void>;
  /** Tells the person (a modal message box); null where there is nobody to tell (the command line, tests). */
  showError: ((title: string, message: string) => void) | null;
  exit(outcome: 'ok' | 'failed' | 'usage'): void;
}

const FULL =
  'The drive osu-replay-director keeps its files on is full. Free some space on it, then start the app again.';
const NOT_ALLOWED =
  'osu-replay-director is not allowed to use its folders. Check their permissions, then start the app again.';
const NOT_THERE =
  'osu-replay-director could not open its folders. Check that their drive is connected, then start the app again.';

/** What to do about a failure of the file system, by the system's code for it. */
const BY_CODE: Readonly<Record<string, string>> = {
  ENOSPC: FULL,
  EDQUOT: FULL,
  EROFS:
    'The drive osu-replay-director keeps its files on is read-only. Make it writable, then start the app again.',
  EACCES: NOT_ALLOWED,
  EPERM: NOT_ALLOWED,
  ENOENT: NOT_THERE,
  ENOTDIR: NOT_THERE,
  EIO: NOT_THERE,
  ENXIO: NOT_THERE,
  ENODEV: NOT_THERE,
  ESTALE: NOT_THERE,
};

function adviceFor(error: unknown): string | undefined {
  return BY_CODE[String((error as NodeJS.ErrnoException | null)?.code)];
}

/** What went wrong for the person: the error's own message when it has one, and where the log is. */
function startFailureMessage(error: unknown, logs: string): string {
  const message = error instanceof Error ? error.message : String(error);
  const advice = adviceFor(error);
  return [
    ...(advice === undefined ? [] : [advice]),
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
