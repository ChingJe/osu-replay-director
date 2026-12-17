/**
 * The start of the application as lines of the log: one for each step (the process, the
 * single-instance lock, the application being ready, the window, the page, the services), each with
 * the milliseconds since the process began, so that a start that stopped shows where it did. Only
 * the steps and what ended them are written, never anything per frame.
 */

import type { AppLog } from './app-log.ts';

/** Writes the steps of the start; every line says how long after the process began it was written. */
export interface StartupTimeline {
  /** A step that went as expected. */
  mark(step: string): void;
  /** A step that went wrong (written as a warning). */
  problem(step: string): void;
}

/** Milliseconds since the process began (Node's clock of the process). */
function sinceProcessStartMs(): number {
  return process.uptime() * 1000;
}

/** The timeline writing to `log`; `sinceStartMs` is the clock of the lines. */
export function createStartupTimeline(
  log: Pick<AppLog, 'note' | 'warn'>,
  sinceStartMs: () => number = sinceProcessStartMs,
): StartupTimeline {
  const line = (step: string): string => `Startup +${Math.round(sinceStartMs())} ms: ${step}`;
  return {
    mark: (step) => log.note(line(step)),
    problem: (step) => log.warn(line(step)),
  };
}

/** What the timeline reads of the window's page (Electron's `webContents`). */
export interface StartupPage {
  on(event: 'did-finish-load', listener: () => void): unknown;
  on(
    event: 'did-fail-load',
    listener: (
      event: unknown,
      errorCode: number,
      errorDescription: string,
      validatedUrl: string,
      isMainFrame: boolean,
    ) => void,
  ): unknown;
  on(
    event: 'render-process-gone',
    listener: (event: unknown, details: { reason: string; exitCode: number }) => void,
  ): unknown;
  /** Resolves when the page has loaded, rejects when the load failed or was replaced by another. */
  loadURL(url: string): Promise<void>;
}

/**
 * Loads `url` into the window's page and writes how it went: that it loaded, or that the main
 * frame failed (with Chromium's error code and the URL), or that the page's process ended before it
 * loaded. A `loadURL` that rejects is caught here and written as one line saying whether the page
 * had loaded by then; what the page did after it is the next line.
 */
export function loadMainPage(page: StartupPage, url: string, timeline: StartupTimeline): void {
  let loaded = false;
  let rejection: string | null = null;
  const after = (): string =>
    rejection === null ? '' : ` (after loadURL was rejected: ${rejection})`;
  page.on('did-finish-load', () => {
    loaded = true;
    timeline.mark(`page loaded${after()}`);
  });
  page.on('did-fail-load', (_event, errorCode, errorDescription, validatedUrl, isMainFrame) => {
    if (!isMainFrame) return;
    timeline.problem(
      `page failed to load: ${errorDescription} (code ${errorCode}), ${validatedUrl}${after()}`,
    );
  });
  page.on('render-process-gone', (_event, details) => {
    if (loaded) return;
    timeline.problem(
      `the page's process ended before the page loaded: ${details.reason}, exit code ${details.exitCode}`,
    );
  });
  page.loadURL(url).catch((error: unknown) => {
    rejection = error instanceof Error ? error.message : String(error);
    timeline.problem(
      `loadURL was rejected: ${rejection}; the page has ${loaded ? 'loaded already' : 'not loaded yet'}`,
    );
  });
}

/** What the timeline reads of Electron's `app` for a process that ended. */
export interface ChildProcessEvents {
  on(
    event: 'child-process-gone',
    listener: (
      event: unknown,
      details: { type: string; reason: string; exitCode: number; name?: string },
    ) => void,
  ): unknown;
}

/** Writes a Chromium process (the GPU's, a utility's) that ended badly; a clean exit is not written. */
export function watchChildProcesses(app: ChildProcessEvents, timeline: StartupTimeline): void {
  app.on('child-process-gone', (_event, details) => {
    if (details.reason === 'clean-exit') return;
    const name = details.name === undefined || details.name === '' ? '' : ` ${details.name}`;
    timeline.problem(
      `a ${details.type} process${name} ended: ${details.reason}, exit code ${details.exitCode}`,
    );
  });
}
