// Closing the window and quitting (`before-quit`, a system shutdown for one) go through the same
// `CloseGuard`, so the page is asked once; the services close only after it has said it is saved.
import type { CloseGuard } from './close-guard.ts';

export interface PageEvents {
  on(
    event:
      'did-start-loading' | 'render-process-gone' | 'unresponsive' | 'responsive' | 'destroyed',
    listener: () => void,
  ): unknown;
}

export function watchPage(page: PageEvents, guard: CloseGuard): void {
  page.on('did-start-loading', () => guard.loading());
  page.on('unresponsive', () => guard.stalled(true));
  page.on('responsive', () => guard.stalled(false));
  for (const gone of ['render-process-gone', 'destroyed'] as const) {
    page.on(gone, () => guard.abandon());
  }
}

export interface QuitWhenStartedOptions {
  /** How long the quit waits for the start to end, ms. */
  boundMs: number;
  started(): boolean;
  /** The ordinary quit, which ends the services first. */
  quit(): void;
  exit(code: number): void;
}

/**
 * A start that does not end within `boundMs` must not leave an invisible process holding the
 * single-instance lock, so the application then exits as it is; a start that fails is handled by
 * whoever started it.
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
