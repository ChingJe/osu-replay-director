import { describe, expect, it } from 'vitest';
import { LatestRun } from '../src/play/latest-run.ts';

/** A run whose work the test finishes by hand, recording what it reports. */
function harness() {
  const pending: { value: number; resolve(): void; reject(error: Error): void }[] = [];
  const done: number[] = [];
  const failed: string[] = [];
  let latest = 0;
  const runner = new LatestRun<number>(
    () =>
      new Promise<number>((resolve, reject) => {
        // The work reads the latest choice when it starts, as Auto's does.
        const value = latest;
        pending.push({ value, resolve: () => resolve(value), reject });
      }),
    (value) => done.push(value),
    (error) => failed.push((error as Error).message),
  );
  const ask = (value: number) => {
    latest = value;
    runner.request();
  };
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  return { runner, pending, done, failed, ask, settle };
}

describe('a run of the latest request', () => {
  it('runs a request at once and reports its result', async () => {
    const h = harness();
    h.ask(1);
    expect(h.pending).toHaveLength(1);
    h.pending[0]!.resolve();
    await h.settle();
    expect(h.done).toEqual([1]);
  });

  it('holds requests made while running and then runs once, for the latest only', async () => {
    const h = harness();
    h.ask(1);
    h.ask(2);
    h.ask(3);
    h.ask(4);
    // One run at a time.
    expect(h.pending).toHaveLength(1);
    h.pending[0]!.resolve();
    await h.settle();
    // The first result is overtaken and dropped; one more run, with the latest.
    expect(h.done).toEqual([]);
    expect(h.pending).toHaveLength(2);
    expect(h.pending[1]!.value).toBe(4);
    h.pending[1]!.resolve();
    await h.settle();
    expect(h.done).toEqual([4]);
    expect(h.pending).toHaveLength(2);
  });

  it('reports a failure, and runs the next request as usual', async () => {
    const h = harness();
    h.ask(1);
    h.pending[0]!.reject(new Error('worker lost'));
    await h.settle();
    expect(h.failed).toEqual(['worker lost']);
    expect(h.done).toEqual([]);
    h.ask(2);
    expect(h.pending).toHaveLength(2);
    h.pending[1]!.resolve();
    await h.settle();
    expect(h.done).toEqual([2]);
  });

  it('drops a failure overtaken by newer requests, running them instead', async () => {
    const h = harness();
    h.ask(1);
    h.ask(2);
    h.pending[0]!.reject(new Error('stale'));
    await h.settle();
    expect(h.failed).toEqual([]);
    expect(h.pending).toHaveLength(2);
    h.pending[1]!.resolve();
    await h.settle();
    expect(h.done).toEqual([2]);
  });

  it('reports nothing once disposed, and takes no more requests', async () => {
    const h = harness();
    h.ask(1);
    h.runner.dispose();
    h.pending[0]!.resolve();
    await h.settle();
    h.ask(2);
    expect(h.done).toEqual([]);
    expect(h.pending).toHaveLength(1);
  });

  it('drops a run made stale by a change still to be requested, and plays that change', async () => {
    const h = harness();
    h.ask(1);
    // A newer choice comes in; its request is made only later (the settling time).
    h.runner.invalidate();
    h.pending[0]!.resolve();
    await h.settle();
    // The older frames are never played.
    expect(h.done).toEqual([]);
    h.ask(2);
    expect(h.pending).toHaveLength(2);
    h.pending[1]!.resolve();
    await h.settle();
    expect(h.done).toEqual([2]);
  });

  it('keeps a stale run from being played even when the request comes while it runs', async () => {
    const h = harness();
    h.ask(1);
    h.runner.invalidate();
    h.ask(2);
    h.pending[0]!.resolve();
    await h.settle();
    expect(h.done).toEqual([]);
    expect(h.pending[1]!.value).toBe(2);
    h.pending[1]!.resolve();
    await h.settle();
    expect(h.done).toEqual([2]);
  });

  it('does not let an error thrown while reporting escape the run', async () => {
    const errors: unknown[] = [];
    const original = console.error;
    console.error = (error: unknown) => errors.push(error);
    try {
      const runner = new LatestRun<number>(
        () => Promise.resolve(1),
        () => {
          throw new Error('render failed');
        },
        () => {},
      );
      runner.request();
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(errors).toHaveLength(1);
    } finally {
      console.error = original;
    }
  });
});
