/** What a clock gives the links: the time, and a wait that can be cut short. */
export interface LinkClock {
  now(): number;
  /** Resolves after `ms`; `cancel` resolves it at once. */
  delay(ms: number): { done: Promise<void>; cancel(): void };
}

/** The system's clock. */
export const systemClock: LinkClock = {
  now: () => Date.now(),
  delay(ms) {
    let timer: NodeJS.Timeout | undefined;
    let resolve!: () => void;
    const done = new Promise<void>((resolveDone) => {
      resolve = resolveDone;
      timer = setTimeout(resolveDone, ms);
    });
    return {
      done,
      cancel: () => {
        clearTimeout(timer);
        resolve();
      },
    };
  },
};
