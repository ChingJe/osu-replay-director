// Something for a fake to hold code at, and for a test to let go of.

export interface Gate {
  /** Awaiting this holds the code until `release` is called. */
  wait: PromiseLike<void>;
  release: () => void;
  /** How many times `wait` was awaited: a test waits for this to see that code reached the gate. */
  arrivals: () => number;
}

/** A gate that stays shut until `release` is called. */
export function gate(): Gate {
  let release = (): void => {};
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  let arrivals = 0;
  const wait: PromiseLike<void> = {
    // biome-ignore lint/suspicious/noThenProperty: a thenable is the point: its being awaited is counted.
    then(onFulfilled, onRejected) {
      arrivals++;
      return released.then(onFulfilled, onRejected);
    },
  };
  return { wait, release, arrivals: () => arrivals };
}
