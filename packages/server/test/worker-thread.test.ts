import { describe, expect, it } from 'vitest';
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
    const started = Date.now();
    await endWorker(worker);
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it('does not wait for ever for a worker that never says it is ready', async () => {
    const worker = startWorker(fixture('mute-worker.mjs'));
    await endWorker(worker, 100);
  });

  it('resolves for a worker that has already ended by itself', async () => {
    const worker = startWorker(fixture('crashing-worker.mjs'));
    worker.on('error', () => {});
    worker.postMessage('anything');
    await new Promise((resolve) => worker.once('exit', resolve));
    await endWorker(worker);
  });
});
