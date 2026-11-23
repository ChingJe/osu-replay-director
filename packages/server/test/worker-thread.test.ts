import { EventEmitter } from 'node:events';
import type { Worker } from 'node:worker_threads';
import { describe, expect, it, vi } from 'vitest';
import { endWorker, startWorker } from '../src/media/worker-thread.ts';

const fixture = (name: string) => new URL(`./fixtures/${name}`, import.meta.url);

describe('worker threads of the media code', () => {
  it('ends a worker that is given up on while it starts only once its script is loaded', async () => {
    const worker = startWorker(fixture('slow-start-worker.mjs'));
    const seen: string[] = [];
    worker.on('message', () => seen.push('ready'));
    worker.on('exit', () => seen.push('exit'));
    await endWorker(worker);
    expect(seen).toEqual(['ready', 'exit']);
  });

  it('ends a worker at once when it is ready', async () => {
    const worker = startWorker(fixture('slow-start-worker.mjs'));
    await new Promise((resolve) => worker.once('message', resolve));
    // Were it to wait for the ready wait, this would not return before the test times out.
    await endWorker(worker, { readyMs: 600_000 });
  });

  it('does not wait for ever for a worker that never says it is ready', async () => {
    const worker = startWorker(fixture('mute-worker.mjs'));
    await endWorker(worker, { readyMs: 100 });
  });

  it('resolves for a worker that has already ended by itself', async () => {
    const worker = startWorker(fixture('crashing-worker.mjs'));
    worker.on('error', () => {});
    worker.postMessage('anything');
    await new Promise((resolve) => worker.once('exit', resolve));
    await endWorker(worker);
  });

  it('does not wait for ever for a thread that cannot be ended', async () => {
    // A thread stuck in a read that never returns: terminate() does not resolve.
    const listeners = new Map<string, Array<(...args: unknown[]) => void>>();
    const stuck = {
      on: (event: string, listener: (...args: unknown[]) => void) => {
        listeners.set(event, [...(listeners.get(event) ?? []), listener]);
      },
      once: (event: string, listener: (...args: unknown[]) => void) => {
        listeners.set(event, [...(listeners.get(event) ?? []), listener]);
      },
      off: () => {},
      terminate: () => new Promise<number>(() => {}),
    } as unknown as Worker;
    // Not started by `startWorker`, so it is neither ready nor gone: ended after the ready wait.
    // Fake timers, so that the waits are the test's to pass and the machine's load is not a factor.
    vi.useFakeTimers();
    try {
      let settled = false;
      const ending = endWorker(stuck, { readyMs: 20, terminateMs: 50 }).then(() => {
        settled = true;
      });
      await vi.advanceTimersByTimeAsync(20 + 49);
      expect(settled).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      await ending;
      expect(settled).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('stops listening to a worker once it has ended it', async () => {
    const fake = Object.assign(new EventEmitter(), {
      terminate: () => Promise.resolve(0),
    });
    const worker = fake as unknown as Worker;
    const before = { message: fake.listenerCount('message'), exit: fake.listenerCount('exit') };
    const ending = endWorker(worker, { readyMs: 1000 });
    fake.emit('message', { workerReady: true });
    await ending;
    expect(fake.listenerCount('message')).toBe(before.message);
    expect(fake.listenerCount('exit')).toBe(before.exit);
  });
});
