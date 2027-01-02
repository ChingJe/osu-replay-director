// Ending the application waits for the page to write what it still holds. A page that loads for the
// first time, does not answer in time, does not respond or is gone does not keep it open.

/**
 * `ready`: the page can be asked; `close`: saved; `asking`: about to ask the user; `shown`: the
 * question is up, with no time limit; `stay`: the user chose to stay.
 */
export type CloseAnswer = 'ready' | 'close' | 'asking' | 'shown' | 'stay';

export interface CloseGuardOptions {
  /** Asks the page to write what it holds; false when there is no page to ask. */
  ask(): boolean;
  /** How long the page has to answer, ms. */
  timeoutMs: number;
  /** How long the page has from `asking` until the question is on the screen, ms. */
  askingTimeoutMs: number;
}

export interface CloseGuard {
  /**
   * Asks the page to write and resolves to whether to go on (close, quit): true when it is
   * saved, the user chose to quit anyway, or no page answers; false when the user chose to stay.
   * Once true, the guard lets everything through.
   */
  request(): Promise<boolean>;
  /** The window's `close` event: held back until the page answered; `close` closes the window. */
  onClose(event: { preventDefault(): void }, close: () => void): void;
  answer(answer: CloseAnswer): void;
  abandon(): void;
  /** False when it responds again. */
  stalled(stalled: boolean): void;
  /** The page is loading: one that was ready before is asked once it is ready again. */
  loading(): void;
  /** The user's session ends: nothing is waited for any more. */
  sessionEnds(): void;
}

export function createCloseGuard(options: CloseGuardOptions): CloseGuard {
  let allowed = false;
  let ready = false;
  let wasReady = false;
  let stalled = false;
  let waiting: {
    promise: Promise<boolean>;
    settle: (goOn: boolean) => void;
    timer: ReturnType<typeof setTimeout> | undefined;
  } | null = null;
  const settle = (goOn: boolean): void => {
    if (waiting === null) return;
    const { settle: resolve, timer } = waiting;
    clearTimeout(timer);
    waiting = null;
    if (goOn) allowed = true;
    resolve(goOn);
  };
  const closeAfter = (ms: number): void => {
    if (waiting === null) return;
    clearTimeout(waiting.timer);
    waiting.timer = setTimeout(() => settle(true), ms);
  };
  const request = (): Promise<boolean> => {
    if (allowed) return Promise.resolve(true);
    if (waiting !== null) return waiting.promise;
    if (!wasReady || stalled) {
      allowed = true;
      return Promise.resolve(true);
    }
    let resolve: (goOn: boolean) => void = () => {};
    const promise = new Promise<boolean>((done) => {
      resolve = done;
    });
    waiting = { promise, settle: resolve, timer: undefined };
    if (ready && !options.ask()) {
      settle(true);
      return promise;
    }
    closeAfter(options.timeoutMs);
    return promise;
  };
  return {
    request,
    onClose(event, close) {
      if (allowed) return;
      event.preventDefault();
      // Closed once, whoever asked while the page was being asked.
      if (waiting !== null) return;
      void request().then((goOn) => {
        if (goOn) close();
      });
    },
    answer(answer) {
      if (answer === 'ready') {
        ready = true;
        wasReady = true;
        if (waiting !== null && options.ask()) closeAfter(options.timeoutMs);
        return;
      }
      if (waiting === null) return;
      if (answer === 'close') settle(true);
      else if (answer === 'asking') closeAfter(options.askingTimeoutMs);
      else if (answer === 'shown') clearTimeout(waiting.timer);
      else settle(false);
    },
    abandon() {
      ready = false;
      wasReady = false;
      settle(true);
    },
    stalled(now) {
      stalled = now;
      if (now) settle(true);
    },
    loading() {
      ready = false;
      stalled = false;
      // The question went with the page that showed it; the page that loads is asked anew.
      closeAfter(options.timeoutMs);
    },
    sessionEnds() {
      allowed = true;
      settle(true);
    },
  };
}
