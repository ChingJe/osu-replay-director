/**
 * The render window: a hidden window of the application that renders exports, so that the main
 * window stays free and the command line can export without showing anything.
 *
 * It loads the application's export page (`export.html`, built without any of the interface: it
 * asks `exportWorker.next` for work, renders, and waits for `exportWorker.wake`). Same preload
 * and security settings as the main window, never shown, `backgroundThrottling: false` (a hidden
 * page's timers must not be slowed), a 320x180 size (the export draws on its own canvas at the
 * video's size). Only this window may call the `exportWorker.*` channels, and it may call
 * nothing else but `app.info`, `library.*` reads, `pp.*` and `osuApi.*` reads that the export
 * needs (see `window-access.ts`).
 *
 * It is created when the queue has work and closed after the queue has been idle for a minute
 * (`RenderWindowKeeper`); on the command line it goes when the application exits, once its jobs
 * are done.
 */
import { BrowserWindow } from 'electron';
import { EXPORT_PAGE_ANSWER_MS } from '@ord/core';
import type { ExportPageApi } from '@ord/core';
import { invisibleWindowOptions } from './background-windows.ts';
import { logRenderWindow } from './render-window-log.ts';
import type { RenderWindowLog } from './render-window-log.ts';
import { secureWebPreferences } from './window-access.ts';

export interface RenderWindowOptions {
  /** The preload script (the main window's). */
  preload: string;
  /** The export page's URL (production or the dev server; see `appPages`). */
  pageUrl: string;
  /** Test runs on a desktop (see `background-windows.ts`): nothing of the window can be seen on Windows. */
  background?: boolean;
  /** Where the window's own events are written (the application's log); nowhere when absent. */
  log?: RenderWindowLog;
}

/** Creates the hidden render window and loads the export page. */
export function createRenderWindow(options: RenderWindowOptions): BrowserWindow {
  const window = new BrowserWindow({
    width: 320,
    height: 180,
    show: false,
    title: 'osu-replay-director',
    ...invisibleWindowOptions(options.background ?? false, 320, 180),
    webPreferences: secureWebPreferences(options.preload, { backgroundThrottling: false }),
  });
  // It never goes anywhere else and opens nothing.
  window.webContents.on('will-navigate', (event) => event.preventDefault());
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  if (options.log) logRenderWindow(window.webContents, options.log);
  void window.loadURL(options.pageUrl);
  return window;
}

/** How long `pageReplayJob` waits for the page to load, start and answer, ms; each sign of life restarts it. */
const PAGE_ANSWER_TIMEOUT_MS = EXPORT_PAGE_ANSWER_MS;

/**
 * Signs that the page is still at work on an answer (a file it brought into the library moved
 * on): `onSign` calls the listener at each sign and returns the function that stops it.
 */
export interface PageActivity {
  onSign(listener: () => void): () => void;
}

/**
 * Asks the render window's page for the job of a library replay with the user's settings
 * (`ExportPageApi.replayJob`, `window.ordExportPage` of the page): the settings
 * are the page's. The answer is unchecked (the caller checks it with `checkExportJob`). Rejects when the page
 * does not answer in time (a sign of life from `activity` restarts the wait: a video being
 * converted for the job takes as long as it takes while it moves on), fails to load, or its
 * process goes away meanwhile.
 */
export async function pageReplayJob(
  window: BrowserWindow,
  request: Parameters<ExportPageApi['replayJob']>[0],
  activity?: PageActivity,
  timeoutMs: number = PAGE_ANSWER_TIMEOUT_MS,
): Promise<unknown> {
  // The method the script calls, named through the page's interface so that a rename is seen.
  const method: keyof ExportPageApi = 'replayJob';
  const contents = window.webContents;
  const cleanups: (() => void)[] = [];
  /** Rejects when `event` of the window's contents comes. */
  const failOn = (event: 'render-process-gone' | 'did-fail-load' | 'destroyed', message: string) =>
    new Promise<never>((_resolve, reject) => {
      const listener = () => reject(new Error(message));
      contents.once(event as 'destroyed', listener);
      cleanups.push(() => contents.removeListener(event as 'destroyed', listener));
    });
  const answer = async (): Promise<unknown> => {
    if (contents.isLoading()) {
      await new Promise<void>((resolve) => {
        contents.once('did-finish-load', resolve);
        cleanups.push(() => contents.removeListener('did-finish-load', resolve));
      });
    }
    // The page sets the function as the export page starts. JSON is a valid script literal.
    const script = `(async () => {
      while (!window.ordExportPage) await new Promise((resolve) => setTimeout(resolve, 25));
      return window.ordExportPage.${method}(${JSON.stringify(request)});
    })()`;
    return contents.executeJavaScript(script);
  };
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    const arm = (): void => {
      clearTimeout(timer);
      timer = setTimeout(
        () => reject(new Error('The render window did not answer in time.')),
        timeoutMs,
      );
    };
    arm();
    const stop = activity?.onSign(arm);
    if (stop !== undefined) cleanups.push(stop);
  });
  const answering = answer();
  // It may still fail once something else has ended the wait.
  answering.catch(() => {});
  try {
    return await Promise.race([
      answering,
      timeout,
      failOn('render-process-gone', 'The render window stopped.'),
      failOn('destroyed', 'The render window was closed.'),
      failOn('did-fail-load', 'The render window did not load.'),
    ]);
  } finally {
    clearTimeout(timer);
    for (const cleanup of cleanups) cleanup();
  }
}
