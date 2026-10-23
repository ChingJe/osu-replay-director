/**
 * The render window: a hidden window of the application that renders exports, so that the main
 * window stays free and the command line can export without showing anything.
 *
 * It loads the application's page with `#export` (the page then starts its export mode instead
 * of the library: it asks `exportWorker.next` for work, renders, and waits for
 * `exportWorker.wake`). Same preload and security settings as the main window, never shown,
 * `backgroundThrottling: false` (a hidden page's timers must not be slowed), a 320x180 size (the
 * export draws on its own canvas at the video's size). Only this window may call the
 * `exportWorker.*` channels, and it may call nothing else but `app.info`, `library.*` reads,
 * `pp.*` and `osuApi.*` reads that the export needs (see `render-window-keeper.ts`).
 *
 * It is created when the queue has work and closed after the queue has been idle for a minute
 * (`RenderWindowKeeper`); on the command line it goes when the application exits, once its jobs
 * are done.
 */
import { BrowserWindow } from 'electron';
import { EXPORT_MODE_HASH } from '@ord/core';
import type { ExportBeatmap } from '@ord/core';

export interface RenderWindowOptions {
  /** The preload script (the main window's). */
  preload: string;
  /** The application's page URL (production or the dev server); `#export` is added. */
  pageUrl: string;
}

/** Creates the hidden render window and loads the page in export mode. */
export function createRenderWindow(options: RenderWindowOptions): BrowserWindow {
  const window = new BrowserWindow({
    width: 320,
    height: 180,
    show: false,
    title: 'osu-replay-director',
    webPreferences: {
      preload: options.preload,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      nodeIntegrationInSubFrames: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
      spellcheck: false,
      backgroundThrottling: false,
    },
  });
  // It never goes anywhere else and opens nothing.
  window.webContents.on('will-navigate', (event) => event.preventDefault());
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  const url = new URL(options.pageUrl);
  url.hash = EXPORT_MODE_HASH;
  void window.loadURL(url.href);
  return window;
}

/** How long `pageReplayJob` waits for the page's export mode to start, ms. */
const PAGE_START_TIMEOUT_MS = 10_000;

/**
 * Asks the render window's page for the job of a library replay with the user's settings
 * (`window.ordExportPage.replayJob` of the page's export mode): the settings are the page's.
 * The answer is unchecked (the caller checks it with `checkExportJob`).
 */
export async function pageReplayJob(
  window: BrowserWindow,
  request: { replayId: string; beatmap: ExportBeatmap },
): Promise<unknown> {
  const contents = window.webContents;
  if (contents.isLoading()) {
    await new Promise<void>((resolve, reject) => {
      contents.once('did-finish-load', () => resolve());
      contents.once('did-fail-load', () => reject(new Error('The render window did not load.')));
    });
  }
  // The page sets the function as its export mode starts. JSON is a valid script literal.
  const script = `(async () => {
    const until = Date.now() + ${PAGE_START_TIMEOUT_MS};
    while (!window.ordExportPage && Date.now() < until) {
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    if (!window.ordExportPage) throw new Error('The export page did not start.');
    return window.ordExportPage.replayJob(${JSON.stringify(request)});
  })()`;
  return contents.executeJavaScript(script);
}
