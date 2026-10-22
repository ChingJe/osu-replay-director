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
 * `pp.*` and `osuApi.*` reads that the export needs.
 *
 * It is created when the first job is queued and closed after the queue has been idle for a
 * minute (or at once on the command line, when its jobs are done).
 */
import type { BrowserWindow } from 'electron';

export interface RenderWindowOptions {
  /** The preload script (the main window's). */
  preload: string;
  /** The application's page URL (production or the dev server); `#export` is added. */
  pageUrl: string;
}

/** Creates the hidden render window and loads the page in export mode. */
export function createRenderWindow(options: RenderWindowOptions): BrowserWindow {
  void options;
  throw new Error('not implemented');
}

/** The URL fragment that starts the page's export mode. */
export const EXPORT_MODE_HASH = '#export';
