/**
 * Closing the window waits for the page to write what it still holds (projects and settings it
 * could not write yet). The window's `close` event is held back and the page is asked; it answers
 * that it is saved (`close`), that it is asking the user what to do (`asking`: no time limit any
 * more) or that the user chose to stay (`stay`). A page that does not answer in time (hung or
 * gone) does not keep the window open.
 */

export type CloseAnswer = 'close' | 'asking' | 'stay';

export interface CloseGuardOptions {
  /** Asks the page to write what it holds; false when there is no page to ask. */
  ask(): boolean;
  /** How long the page has to answer, ms. */
  timeoutMs: number;
}

export interface CloseGuard {
  /** The window's `close` event: held back until the page answered; `close` closes the window. */
  onClose(event: { preventDefault(): void }, close: () => void): void;
  /** The page's answer. */
  answer(answer: CloseAnswer): void;
}

export function createCloseGuard(options: CloseGuardOptions): CloseGuard {
  let allowed = false;
  let waiting: { close: () => void; timer: ReturnType<typeof setTimeout> | undefined } | null =
    null;
  const finish = (): void => {
    if (waiting === null) return;
    const { close, timer } = waiting;
    clearTimeout(timer);
    waiting = null;
    allowed = true;
    close();
  };
  return {
    onClose(event, close) {
      if (allowed) return;
      event.preventDefault();
      if (waiting !== null) return;
      waiting = { close, timer: undefined };
      if (!options.ask()) {
        finish();
        return;
      }
      waiting.timer = setTimeout(finish, options.timeoutMs);
    },
    answer(answer) {
      if (waiting === null) return;
      if (answer === 'close') finish();
      else if (answer === 'asking') clearTimeout(waiting.timer);
      else {
        clearTimeout(waiting.timer);
        waiting = null;
      }
    },
  };
}
