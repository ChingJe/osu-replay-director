/**
 * What the render window's page does that a report of a video that never came out needs to see:
 * that it opened and loaded, and that it failed to load, became unresponsive or its process
 * went away. Electron is reached only through `RenderWindowEvents`, so this is tested without it.
 */

/** The events of a window's `webContents` the log follows. */
export interface RenderWindowEvents {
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
  on(event: 'did-finish-load', listener: () => void): unknown;
  on(
    event: 'render-process-gone',
    listener: (event: unknown, details: { reason: string; exitCode: number }) => void,
  ): unknown;
  on(event: 'unresponsive' | 'responsive', listener: () => void): unknown;
}

/** Where the lines go: `note` is information the log file keeps, `warn` a problem. */
export interface RenderWindowLog {
  note(message: string): void;
  warn(message: string): void;
}

/** Chromium's code for a load that was cancelled by another navigation: not a failure. */
const ERR_ABORTED = -3;

/** Writes the render window's own events to `log`; the lines never hold the page's address. */
export function logRenderWindow(contents: RenderWindowEvents, log: RenderWindowLog): void {
  log.note('Render window: opened.');
  contents.on('did-finish-load', () => log.note('Render window: the page loaded.'));
  contents.on('did-fail-load', (_event, errorCode, errorDescription, _url, isMainFrame) => {
    if (!isMainFrame || errorCode === ERR_ABORTED) return;
    log.warn(`Render window: the page failed to load (${errorDescription}, code ${errorCode}).`);
  });
  contents.on('render-process-gone', (_event, details) => {
    if (details.reason === 'clean-exit') return;
    log.warn(
      `Render window: the page's process went away (${details.reason}, exit code ${details.exitCode}).`,
    );
  });
  contents.on('unresponsive', () => log.warn('Render window: the page stopped responding.'));
  contents.on('responsive', () => log.note('Render window: the page responds again.'));
}
