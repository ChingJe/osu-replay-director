import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { random } from '../../../test-support/random.ts';
import type { Rng } from '../../../test-support/random.ts';
import { READ_CONCURRENCY, readInOrder, readWindow } from '../src/installs/ordered-reads.ts';
import type { ReadInOrderOptions } from '../src/installs/ordered-reads.ts';

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (error: unknown) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Lets the event loop turn once, so every promise callback already queued has run. */
const flush = (): Promise<void> => new Promise<void>((resolve) => setImmediate(resolve));

// Reads that fail while an earlier item is handled must never surface as unhandled rejections.
const unhandled: unknown[] = [];
const onUnhandled = (reason: unknown): void => {
  unhandled.push(reason);
};
beforeEach(() => {
  unhandled.length = 0;
  process.on('unhandledRejection', onUnhandled);
});
afterEach(async () => {
  await flush();
  process.off('unhandledRejection', onUnhandled);
  expect(unhandled).toEqual([]);
});

/**
 * Runs `readInOrder` over `count` items whose reads the test settles by hand, recording what
 * starts, what is used and how many reads are in flight.
 */
function controlled(
  count: number,
  options: ReadInOrderOptions & { useThrowsAt?: number; onUse?: (index: number) => void } = {},
) {
  const items = Array.from({ length: count }, (_, index) => index);
  const reads = new Map<number, Deferred<number>>();
  const settledReads = new Set<number>();
  const started: number[] = [];
  const used: number[] = [];
  let inFlight = 0;
  let maxInFlight = 0;
  const result = {
    state: 'pending' as 'pending' | 'resolved' | 'rejected',
    error: undefined as unknown,
    inFlightAtEnd: -1,
  };
  const run = readInOrder(
    items,
    (item) => {
      started.push(item);
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      const read = deferred<number>();
      reads.set(item, read);
      return read.promise.finally(() => {
        inFlight--;
        settledReads.add(item);
      });
    },
    (value, item, index) => {
      expect(value).toBe(item * 10);
      expect(settledReads.has(index)).toBe(true);
      used.push(index);
      options.onUse?.(index);
      if (index === options.useThrowsAt) throw new Error(`use ${index}`);
    },
    options,
  ).then(
    () => {
      result.state = 'resolved';
      result.inFlightAtEnd = inFlight;
    },
    (error: unknown) => {
      result.state = 'rejected';
      result.error = error;
      result.inFlightAtEnd = inFlight;
    },
  );
  return {
    started,
    used,
    result,
    run,
    inFlight: () => inFlight,
    maxInFlight: () => maxInFlight,
    async resolve(...indices: number[]) {
      for (const index of indices) reads.get(index)!.resolve(index * 10);
      await flush();
    },
    async reject(index: number, error: unknown) {
      reads.get(index)!.reject(error);
      await flush();
    },
  };
}

describe('readInOrder', () => {
  it('does nothing for an empty list', async () => {
    let calls = 0;
    await readInOrder(
      [],
      async () => {
        calls++;
      },
      () => {
        calls++;
      },
    );
    expect(calls).toBe(0);
  });

  it('uses the results in item order when the reads finish out of order', async () => {
    const run = controlled(6, { concurrency: 3 });
    await flush();
    expect(run.started).toEqual([0, 1, 2]);
    await run.resolve(2, 1);
    expect(run.used).toEqual([]);
    expect(run.started).toEqual([0, 1, 2, 3, 4]);
    await run.resolve(0);
    expect(run.used).toEqual([0, 1, 2]);
    await run.resolve(5, 4, 3);
    await run.run;
    expect(run.used).toEqual([0, 1, 2, 3, 4, 5]);
    expect(run.result).toMatchObject({ state: 'resolved', inFlightAtEnd: 0 });
  });

  it('reads one at a time with a concurrency of 1', async () => {
    const run = controlled(3, { concurrency: 1 });
    for (const index of [0, 1, 2]) {
      await flush();
      expect(run.started).toEqual([0, 1, 2].slice(0, index + 1));
      await run.resolve(index);
    }
    await run.run;
    expect(run.maxInFlight()).toBe(1);
    expect(run.used).toEqual([0, 1, 2]);
  });

  it(`has at most ${READ_CONCURRENCY} reads in flight by default`, async () => {
    const run = controlled(20);
    for (let index = 0; index < 20; index++) {
      await flush();
      expect(run.inFlight()).toBeLessThanOrEqual(READ_CONCURRENCY);
      await run.resolve(index);
    }
    await run.run;
    expect(run.maxInFlight()).toBe(READ_CONCURRENCY);
    expect(run.used).toHaveLength(20);
  });

  it('reads no further ahead than its window', async () => {
    const window = readWindow(2);
    expect(window).toBeGreaterThan(2);
    const run = controlled(30, { concurrency: 2 });
    await flush();
    // The first read stays slow while every later one finishes at once.
    for (let index = 1; index < 30 && run.started.includes(index); index++) {
      await run.resolve(index);
    }
    expect(run.started).toEqual([...Array(window).keys()]);
    expect(run.used).toEqual([]);
    await run.resolve(0);
    expect(run.used).toEqual([...Array(window).keys()]);
    expect(run.started).toHaveLength(window + 2);
    for (let index = window; index < 30; index++) await run.resolve(index);
    await run.run;
    expect(run.used).toHaveLength(30);
  });

  it('starts no read when the signal has already aborted', async () => {
    const controller = new AbortController();
    const reason = new Error('cancelled');
    controller.abort(reason);
    const run = controlled(5, { signal: controller.signal });
    await run.run;
    expect(run.started).toEqual([]);
    expect(run.result).toMatchObject({ state: 'rejected', error: reason });
  });

  it('when aborted while reading, uses the item whose turn it is, starts nothing more and rejects once the reads settled', async () => {
    const controller = new AbortController();
    const reason = new Error('cancelled');
    const run = controlled(10, { concurrency: 3, signal: controller.signal });
    await flush();
    await run.resolve(0);
    expect(run.used).toEqual([0]);
    expect(run.started).toEqual([0, 1, 2, 3]);
    // Item 1's turn has come: like a one-at-a-time loop waiting for its read, it is still used.
    controller.abort(reason);
    await run.resolve(2);
    expect(run.started).toEqual([0, 1, 2, 3]);
    // Item 1 and 3 still read: the call must not end before they do.
    expect(run.result.state).toBe('pending');
    await run.resolve(1);
    expect(run.used).toEqual([0, 1]);
    expect(run.result.state).toBe('pending');
    await run.reject(3, new Error('late failure'));
    await run.run;
    expect(run.result).toMatchObject({ state: 'rejected', error: reason, inFlightAtEnd: 0 });
    expect(run.started).toEqual([0, 1, 2, 3]);
    expect(run.used).toEqual([0, 1]);
  });

  it("when aborted during the last item's read, uses it and resolves", async () => {
    const controller = new AbortController();
    const run = controlled(4, { concurrency: 2, signal: controller.signal });
    await flush();
    await run.resolve(0, 1);
    await run.resolve(2);
    expect(run.used).toEqual([0, 1, 2]);
    expect(run.started).toEqual([0, 1, 2, 3]);
    controller.abort(new Error('cancelled'));
    await run.resolve(3);
    await run.run;
    expect(run.used).toEqual([0, 1, 2, 3]);
    expect(run.result).toMatchObject({ state: 'resolved', inFlightAtEnd: 0 });
  });

  it('when aborted while using a result, uses no later item', async () => {
    const controller = new AbortController();
    const reason = new Error('cancelled');
    const run = controlled(6, {
      concurrency: 2,
      signal: controller.signal,
      onUse: (index) => {
        if (index === 1) controller.abort(reason);
      },
    });
    await flush();
    await run.resolve(1, 0);
    expect(run.used).toEqual([0, 1]);
    expect(run.started).toEqual([0, 1, 2, 3]);
    expect(run.result.state).toBe('pending');
    await run.resolve(2, 3);
    await run.run;
    expect(run.used).toEqual([0, 1]);
    expect(run.result).toMatchObject({ state: 'rejected', error: reason, inFlightAtEnd: 0 });
  });

  it("rejects with a read's error at that item's turn, after the reads in flight settled", async () => {
    const failure = new Error('read 2');
    const run = controlled(10, { concurrency: 3 });
    await flush();
    // The failure comes first, while items 0 and 1 are still read.
    await run.reject(2, failure);
    expect(run.used).toEqual([]);
    expect(run.started).toEqual([0, 1, 2, 3]);
    await run.resolve(0, 1);
    expect(run.used).toEqual([0, 1]);
    expect(run.started).toEqual([0, 1, 2, 3, 4, 5]);
    expect(run.result.state).toBe('pending');
    await run.resolve(3, 4);
    expect(run.result.state).toBe('pending');
    await run.resolve(5);
    await run.run;
    expect(run.used).toEqual([0, 1]);
    expect(run.result).toMatchObject({ state: 'rejected', error: failure, inFlightAtEnd: 0 });
    expect(run.started).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it('rejects with the error `use` throws, after the reads in flight settled', async () => {
    const run = controlled(8, { concurrency: 2, useThrowsAt: 1 });
    await flush();
    await run.resolve(0, 1);
    expect(run.used).toEqual([0, 1]);
    expect(run.result.state).toBe('pending');
    await run.resolve(2, 3);
    await run.run;
    expect(run.result).toMatchObject({ state: 'rejected', inFlightAtEnd: 0 });
    expect((run.result.error as Error).message).toBe('use 1');
    expect(run.started).toEqual([0, 1, 2, 3]);
  });

  it('turns a read that throws before returning a promise into a rejection at its turn', async () => {
    const used: number[] = [];
    const run = readInOrder(
      [0, 1, 2],
      (item) => {
        if (item === 1) throw new Error('thrown');
        return Promise.resolve(item);
      },
      (value) => {
        used.push(value);
      },
    );
    await expect(run).rejects.toThrow('thrown');
    expect(used).toEqual([0]);
  });

  it('refuses a concurrency that is not a whole number of at least 1', async () => {
    for (const concurrency of [0, -1, 1.5, Number.NaN]) {
      await expect(
        readInOrder(
          [1],
          async () => 1,
          () => {},
          { concurrency },
        ),
      ).rejects.toThrow(RangeError);
    }
  });
});

/** The reads and uses of one run, and how it ended. */
interface RunRecord {
  used: number[];
  outcome: { state: 'resolved' } | { state: 'rejected'; error: unknown };
}

/**
 * The plain one-at-a-time loop that `readInOrder` must be equivalent to, shaped like the scan
 * loops it replaced: the signal is checked only at the top of each item's turn.
 */
async function sequential<T, R>(
  items: readonly T[],
  read: (item: T, index: number) => Promise<R>,
  use: (result: R, item: T, index: number) => void,
  signal?: AbortSignal,
): Promise<void> {
  for (const [index, item] of items.entries()) {
    signal?.throwIfAborted();
    const result = await read(item, index);
    use(result, item, index);
  }
}

interface Plan {
  count: number;
  concurrency: number;
  /** The item whose read fails; -1 for none. */
  readFailsAt: number;
  /** The item whose use throws; -1 for none. */
  useThrowsAt: number;
  /** Aborts right before this item's turn (inside the use of the one before); -1 for never. */
  abortBefore: number;
}

const readError = (index: number) => new Error(`read ${index}`);
const useError = (index: number) => new Error(`use ${index}`);

/**
 * What the one-at-a-time loop does for `plan`, with reads that finish at once. With
 * `abortDuringRead`, the signal also aborts while that item is read.
 */
async function reference(plan: Plan, reason: Error, abortDuringRead = -1): Promise<RunRecord> {
  const controller = new AbortController();
  const used: number[] = [];
  if (plan.abortBefore === 0) controller.abort(reason);
  try {
    await sequential(
      Array.from({ length: plan.count }, (_, index) => index),
      async (item) => {
        if (item === abortDuringRead) controller.abort(reason);
        if (item === plan.readFailsAt) throw readError(item);
        return item;
      },
      (_value, _item, index) => {
        used.push(index);
        if (index + 1 === plan.abortBefore) controller.abort(reason);
        if (index === plan.useThrowsAt) throw useError(index);
      },
      controller.signal,
    );
    return { used, outcome: { state: 'resolved' } };
  } catch (error) {
    return { used, outcome: { state: 'rejected', error } };
  }
}

/**
 * Runs `readInOrder` for `plan` with reads that `rng` settles in a random order (some at once),
 * checking the invariants after every step. With `randomAbort`, the signal also aborts at a
 * random step, while the call waits for the read of the item whose turn it is; the use count at
 * that moment (that item's index) is returned as `abortedAfter`.
 */
async function concurrent(
  plan: Plan,
  rng: Rng,
  reason: Error,
  randomAbort: boolean,
): Promise<RunRecord & { abortedAfter: number }> {
  const controller = new AbortController();
  const used: number[] = [];
  const pending = new Map<number, () => void>();
  let started = 0;
  let startedAfterAbort = 0;
  let inFlight = 0;
  let abortedAfter = -1;
  let ended: RunRecord['outcome'] | null = null;
  const window = readWindow(plan.concurrency);
  if (plan.abortBefore === 0) controller.abort(reason);

  const run = readInOrder(
    Array.from({ length: plan.count }, (_, index) => index),
    (item, index) => {
      expect(index).toBe(started);
      expect(item).toBe(index);
      started++;
      if (controller.signal.aborted) startedAfterAbort++;
      inFlight++;
      expect(inFlight).toBeLessThanOrEqual(plan.concurrency);
      const fails = item === plan.readFailsAt;
      const done = (): void => {
        inFlight--;
      };
      if (rng() < 0.2) {
        // Some reads finish at once (a cached entry needs no file system call).
        done();
        return fails ? Promise.reject(readError(item)) : Promise.resolve(item);
      }
      return new Promise<number>((resolve, reject) => {
        pending.set(item, () => {
          done();
          if (fails) reject(readError(item));
          else resolve(item);
        });
      });
    },
    (value, _item, index) => {
      expect(value).toBe(index);
      expect(index).toBe(used.length);
      expect(pending.has(index)).toBe(false);
      used.push(index);
      if (index + 1 === plan.abortBefore) controller.abort(reason);
      if (index === plan.useThrowsAt) throw useError(index);
    },
    { concurrency: plan.concurrency, signal: controller.signal },
  ).then(
    () => {
      expect(inFlight).toBe(0);
      ended = { state: 'resolved' };
    },
    (error: unknown) => {
      expect(inFlight).toBe(0);
      ended = { state: 'rejected', error };
    },
  );

  await flush();
  while (ended === null) {
    expect(started - used.length).toBeLessThanOrEqual(window);
    expect(inFlight).toBe(pending.size);
    // Often while waiting for the last item, where the abort comes too late to stop anything.
    const chance = used.length === plan.count - 1 ? 0.5 : 0.1;
    if (randomAbort && !controller.signal.aborted && rng() < chance) {
      abortedAfter = used.length;
      controller.abort(reason);
    }
    const waiting = [...pending.keys()];
    if (waiting.length > 0) {
      const index = waiting[Math.floor(rng() * waiting.length)]!;
      const settle = pending.get(index)!;
      pending.delete(index);
      settle();
    }
    await flush();
    // With nothing left to settle, the call has ended by now.
    if (waiting.length === 0) expect(ended).not.toBeNull();
  }
  await run;
  expect(startedAfterAbort).toBe(0);
  expect(pending.size).toBe(0);
  return { used, outcome: ended, abortedAfter };
}

describe('readInOrder against the one-at-a-time loop', () => {
  it('ends the same way for random timings, failures and cancellations', async () => {
    const rng = random(20261213);
    const reason = new Error('cancelled');
    const pick = (count: number, chance: number): number =>
      count > 0 && rng() < chance ? Math.floor(rng() * count) : -1;
    for (let iteration = 0; iteration < 400; iteration++) {
      const count = Math.floor(rng() * 30);
      const randomAbort = rng() < 0.25;
      const plan: Plan = {
        count,
        concurrency: 1 + Math.floor(rng() * 5),
        readFailsAt: pick(count, 0.3),
        useThrowsAt: pick(count, 0.15),
        abortBefore: randomAbort ? -1 : pick(count + 1, 0.3),
      };
      const label = `iteration ${iteration}: ${JSON.stringify(plan)}`;
      const actual = await concurrent(plan, rng, reason, randomAbort);
      if (actual.abortedAfter === -1) {
        expect({ used: actual.used, outcome: actual.outcome }, label).toEqual(
          await reference(plan, reason),
        );
      } else {
        // Aborted at a moment of its own, while waiting for item `abortedAfter`: the loop that
        // reads one at a time is then reading that item, so it is aborted during that read.
        expect({ used: actual.used, outcome: actual.outcome }, label).toEqual(
          await reference(plan, reason, actual.abortedAfter),
        );
      }
    }
  });
});
