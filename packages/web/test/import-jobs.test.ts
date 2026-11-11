import type { AssetInfo, ImportDone, ImportProgress, IpcEvents } from '@ord/core';
import { describe, expect, it } from 'vitest';
import {
  listenToImports,
  runningImports,
  trackImport,
} from '../src/studio/media/import/import-jobs.ts';

type Listener = (payload: never) => void;

/** A bridge whose events a test sends. */
function bridge() {
  const listeners = new Map<string, Listener>();
  return {
    ord: {
      on: (event: string, listener: Listener) => {
        listeners.set(event, listener);
        return () => listeners.delete(event);
      },
    } as unknown as Parameters<typeof listenToImports>[0],
    send<E extends keyof IpcEvents>(event: E, payload: IpcEvents[E]) {
      (listeners.get(event) as ((payload: IpcEvents[E]) => void) | undefined)?.(payload);
    },
  };
}

const ASSET: AssetInfo = {
  sha256: 'a'.repeat(64),
  type: 'mp4',
  name: 'clip.mp4',
  bytes: 10,
  durationMs: 40,
};
const JOB = { jobId: 'j1', name: 'clip.mov', kind: 'convert', copyOf: null, label: null } as const;
const progress = (over: Partial<ImportProgress> = {}): ImportProgress => ({
  jobId: 'j1',
  stage: 'converting',
  ratio: 0.5,
  remainingMs: 4000,
  ...over,
});

describe('the import jobs the page follows', () => {
  it('shows how far a job is and hands over its end once', () => {
    const { ord, send } = bridge();
    const stop = listenToImports(ord);
    const ends: unknown[] = [];
    trackImport(JOB, (end) => ends.push(end));
    expect(runningImports()).toMatchObject([{ jobId: 'j1', stage: 'queued', ratio: null }]);
    send('media.importProgress', progress());
    expect(runningImports()[0]).toMatchObject({
      stage: 'converting',
      ratio: 0.5,
      remainingMs: 4000,
    });
    // A job nobody started here is not listed.
    send('media.importProgress', progress({ jobId: 'other' }));
    expect(runningImports()).toHaveLength(1);
    const done: ImportDone = { jobId: 'j1', asset: ASSET, error: null, speed: 3_000_000 };
    send('media.importDone', done);
    expect(runningImports()).toEqual([]);
    expect(ends).toEqual([
      {
        job: expect.objectContaining({ jobId: 'j1' }),
        asset: ASSET,
        error: null,
        speed: 3_000_000,
      },
    ]);
    // The same end again is nobody's.
    send('media.importDone', done);
    expect(ends).toHaveLength(1);
    stop();
  });

  it('keeps an end that arrives before the answer that names the job', () => {
    const { ord, send } = bridge();
    listenToImports(ord);
    send('media.importDone', {
      jobId: 'j1',
      asset: null,
      error: { code: 'CANCELLED', message: 'x' },
      speed: null,
    });
    const ends: { error: { code: string } | null }[] = [];
    trackImport(JOB, (end) => ends.push(end));
    expect(ends).toHaveLength(1);
    expect(ends[0]!.error?.code).toBe('CANCELLED');
    expect(runningImports()).toEqual([]);
  });
});
