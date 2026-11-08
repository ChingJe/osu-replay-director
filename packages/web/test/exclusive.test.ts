/** Letting one thing at a time run. */
import { describe, expect, it } from 'vitest';
import { Exclusive } from '../src/ui/exclusive.ts';

describe('an exclusive run', () => {
  it('ignores a request made while one is under way, and takes the next once it is over', async () => {
    const exclusive = new Exclusive();
    let started = 0;
    let finish!: () => void;
    const first = exclusive.run(
      () =>
        new Promise<void>((resolve) => {
          started++;
          finish = resolve;
        }),
    );
    await exclusive.run(async () => {
      started++;
    });
    expect(started).toBe(1);
    finish();
    await first;
    await exclusive.run(async () => {
      started++;
    });
    expect(started).toBe(2);
  });

  it('is free again when a run fails', async () => {
    const exclusive = new Exclusive();
    await expect(exclusive.run(() => Promise.reject(new Error('no')))).rejects.toThrow('no');
    let ran = false;
    await exclusive.run(async () => {
      ran = true;
    });
    expect(ran).toBe(true);
  });
});
