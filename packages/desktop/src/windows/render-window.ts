// The hidden window that renders exports, so that the main window stays free and the command line
// exports without showing anything. It loads the export page, built without any of the interface.
import { BrowserWindow } from 'electron';
import { EXPORT_PAGE_ANSWER_MS } from '@ord/core';
import type { ExportPageApi } from '@ord/core';
import { invisibleWindowOptions } from './background-windows.ts';
import { logRenderWindow } from './render-window-log.ts';
import type { RenderWindowLog } from './render-window-log.ts';
import { RENDER_PARTITION, secureWebPreferences } from './window-access.ts';

export interface RenderWindowOptions {
  preload: string;
  pageUrl: string;
  background?: boolean;
  /** Where the window's own events are written (the application's log); nowhere when absent. */
  log?: RenderWindowLog;
}

export function createRenderWindow(options: RenderWindowOptions): BrowserWindow {
  const window = new BrowserWindow({
    // The export draws on its own canvas at the video's size.
    width: 320,
    height: 180,
    show: false,
    title: 'osu-replay-director',
    ...invisibleWindowOptions(options.background ?? false, 320, 180),
    // A hidden page's timers must not be slowed.
    webPreferences: secureWebPreferences(options.preload, {
      backgroundThrottling: false,
      partition: RENDER_PARTITION,
    }),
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
 * Asks the page for a library replay's job with the user's settings: the settings are the page's.
 * The answer is unchecked. Rejects when the page fails to load, its process goes away, or it does
 * not answer in time; a sign of life from `activity` restarts the wait (converting takes a while).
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
