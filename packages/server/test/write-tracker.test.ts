import { describe, expect, it } from 'vitest';
import { until } from '../../../test-support/timing.ts';
import { WriteTracker } from '../src/fs/write-tracker.ts';

function gate(): { wait: Promise<void>; release: () => void } {
  let release = (): void => {};
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { wait, release };
}

describe('the writes in flight', () => {
  it('are waited for, those that fail too, and a failure is still the caller’s', async () => {
    const tracker = new WriteTracker();
    const ended: string[] = [];
    const slowDone = gate();
    const failDone = gate();
    const slow = tracker.track(async () => {
      await slowDone.wait;
      ended.push('slow');
    });
    const failing = tracker.track(async () => {
      await failDone.wait;
      throw new Error('disk full');
    });
    failDone.release();
    await expect(failing).rejects.toThrow('disk full');
    // The slow write is still going: idle does not return before it ends.
    const idle = tracker.idle();
    slowDone.release();
    await idle;
    expect(ended).toEqual(['slow']);
    await slow;
  });

  it('are none when nothing was started, and ones started while waiting are waited for too', async () => {
    const tracker = new WriteTracker();
    await tracker.idle();
    const ended: number[] = [];
    const outerDone = gate();
    const innerDone = gate();
    void tracker.track(async () => {
      await outerDone.wait;
      void tracker.track(async () => {
        await innerDone.wait;
        ended.push(2);
      });
      ended.push(1);
    });
    const idle = tracker.idle();
    outerDone.release();
    await until(() => ended.length === 1, { what: 'the first write to end' });
    innerDone.release();
    await idle;
    expect(ended).toEqual([1, 2]);
  });
});
