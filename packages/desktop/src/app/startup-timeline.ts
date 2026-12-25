// The start as lines of the log, each with the milliseconds since the process began, so that a
// start that stopped shows where. Only the steps are written, never anything per frame.

import type { AppLog } from './app-log.ts';

export interface StartupTimeline {
  mark(step: string): void;
  problem(step: string): void;
}

function sinceProcessStartMs(): number {
  return process.uptime() * 1000;
}

/**
 * The timeline writing to the file of `log` only: a command-line run (`--style-check --json`, an
 * export) keeps its console output exactly as it is. `sinceStartMs` is the clock of the lines.
 */
export function createStartupTimeline(
  log: Pick<AppLog, 'write'>,
  sinceStartMs: () => number = sinceProcessStartMs,
): StartupTimeline {
  const line = (step: string): string => `Startup +${Math.round(sinceStartMs())} ms: ${step}`;
  return {
    mark: (step) => log.write('info', line(step)),
    problem: (step) => log.write('warn', line(step)),
  };
}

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
  /** Resolves when the page has loaded, rejects when the load failed or was replaced by another. */
  loadURL(url: string): Promise<void>;
}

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
  page.loadURL(url).catch((error: unknown) => {
    rejection = error instanceof Error ? error.message : String(error);
    timeline.problem(
      `loadURL was rejected: ${rejection}; the page has ${loaded ? 'loaded already' : 'not loaded yet'}`,
    );
  });
}

export interface ChildProcessEvents {
  on(
    event: 'child-process-gone',
    listener: (
      event: unknown,
      details: { type: string; reason: string; exitCode: number; name?: string },
    ) => void,
  ): unknown;
}

export function watchChildProcesses(app: ChildProcessEvents, timeline: StartupTimeline): void {
  app.on('child-process-gone', (_event, details) => {
    if (details.reason === 'clean-exit') return;
    const name = details.name === undefined || details.name === '' ? '' : ` ${details.name}`;
    timeline.problem(
      `a ${details.type} process${name} ended: ${details.reason}, exit code ${details.exitCode}`,
    );
  });
}
