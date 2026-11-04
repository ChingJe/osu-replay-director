/**
 * The ways the application ends and how each asks the page to write first: closing the window (its
 * `close` event) and quitting (`before-quit`: Cmd+Q on macOS, a system shutdown, the menu), which
 * on macOS comes before any window closes. Both go through the same {@link CloseGuard}, so the
 * question is asked once; the services close only after the page has said it is saved (or the
 * user chose to quit anyway).
 */

import type { CloseGuard } from './close-guard.ts';

/** The events of a window's page the guard watches. */
export interface PageEvents {
  on(
    event: 'did-start-loading' | 'render-process-gone' | 'unresponsive' | 'destroyed',
    listener: () => void,
  ): unknown;
}

/** Tells the guard when its page is loading again, or cannot answer any more. */
export function watchPage(page: PageEvents, guard: CloseGuard): void {
  page.on('did-start-loading', () => guard.loading());
  for (const gone of ['render-process-gone', 'unresponsive', 'destroyed'] as const) {
    page.on(gone, () => guard.abandon());
  }
}

/**
 * The `before-quit` event: while the page has not agreed, the quit is held back; once it has,
 * `proceed` ends the services and quits (which comes back here and goes through).
 */
export function beforeQuit(
  event: { preventDefault(): void },
  guard: CloseGuard,
  proceed: () => void,
  handled: () => boolean,
): void {
  if (handled()) return;
  event.preventDefault();
  void guard.request().then((goOn) => {
    if (goOn) proceed();
  });
}
