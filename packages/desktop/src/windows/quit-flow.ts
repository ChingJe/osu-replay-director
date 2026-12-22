/**
 * The ways the application ends and how each asks the page to write first: closing the window (its
 * `close` event) and quitting (`before-quit`: a system shutdown, for one). Both go through the same
 * {@link CloseGuard}, so the question is asked once; the services close only after the page has
 * said it is saved (or the user chose to quit anyway).
 */

import type { CloseGuard } from './close-guard.ts';

/** The events of a window's page the guard watches. */
export interface PageEvents {
  on(
    event:
      'did-start-loading' | 'render-process-gone' | 'unresponsive' | 'responsive' | 'destroyed',
    listener: () => void,
  ): unknown;
}

/** Tells the guard when its page is loading again, does not respond, or cannot answer any more. */
export function watchPage(page: PageEvents, guard: CloseGuard): void {
  page.on('did-start-loading', () => guard.loading());
  page.on('unresponsive', () => guard.stalled(true));
  page.on('responsive', () => guard.stalled(false));
  for (const gone of ['render-process-gone', 'destroyed'] as const) {
    page.on(gone, () => guard.abandon());
  }
}

/** What {@link quitWhenStarted} needs of the application. */
export interface QuitWhenStartedOptions {
  /** How long the quit waits for the start to end, ms. */
  boundMs: number;
  /** Whether the services exist now. */
  started(): boolean;
  /** The ordinary quit, which ends the services first. */
  quit(): void;
  exit(code: number): void;
}

/**
 * A quit that came while the services were still being built (the window was closed at once):
 * once they exist it goes the ordinary way, which ends them. A start that does not end within
 * `boundMs` must not leave an invisible process holding the single-instance lock, so the
 * application then exits as it is; a start that fails is handled by whoever started it.
 */
export function quitWhenStarted(starting: Promise<unknown>, options: QuitWhenStartedOptions): void {
  let timer: NodeJS.Timeout | undefined;
  const bound = new Promise<'bound'>((resolve) => {
    timer = setTimeout(() => resolve('bound'), options.boundMs);
  });
  void Promise.race([starting.then(() => 'ended' as const), bound]).then(
    (outcome) => {
      clearTimeout(timer);
      if (outcome === 'ended' && options.started()) options.quit();
      else options.exit(0);
    },
    () => clearTimeout(timer),
  );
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
