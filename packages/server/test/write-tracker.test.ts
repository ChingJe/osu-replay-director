import { describe, expect, it } from 'vitest';
import { WriteTracker } from '../src/fs/write-tracker.ts';

describe('the writes in flight', () => {
  it('are waited for, those that fail too, and a failure is still the caller’s', async () => {
    const tracker = new WriteTracker();
    const ended: string[] = [];
    const slow = tracker.track(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
      ended.push('slow');
    });
    const failing = tracker.track(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
      throw new Error('disk full');
    });
    await expect(failing).rejects.toThrow('disk full');
    await tracker.idle();
    expect(ended).toEqual(['slow']);
    await slow;
  });

  it('are none when nothing was started, and ones started while waiting are waited for too', async () => {
    const tracker = new WriteTracker();
    await tracker.idle();
    const ended: number[] = [];
    void tracker.track(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
      void tracker.track(async () => {
        await new Promise((resolve) => setTimeout(resolve, 10));
        ended.push(2);
      });
      ended.push(1);
    });
    await tracker.idle();
    expect(ended).toEqual([1, 2]);
  });
});
