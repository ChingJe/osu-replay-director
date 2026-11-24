// Making a preview's scene views once for each key: a make that fails leaves the key free, so
// nothing waits for it and the next ask tries again.
import { describe, expect, it, vi } from 'vitest';
import { makeOnce } from '../src/studio/preview/make-once.ts';
import type { Making } from '../src/studio/preview/make-once.ts';

const never = () => false;

describe('makeOnce', () => {
  it('makes a key once while it is under way, and again once it is kept or has failed', async () => {
    const making: Making = new Map();
    const create = vi.fn(() => Promise.resolve('view'));
    const done = vi.fn();
    makeOnce(making, 'a', never, create, done, vi.fn());
    makeOnce(making, 'a', never, create, done, vi.fn());
    expect(create).toHaveBeenCalledTimes(1);
    expect(making.size).toBe(1);
    await making.get('a');
    expect(done).toHaveBeenCalledWith('view');
    expect(making.size).toBe(0);
    // A key that is kept is not made.
    makeOnce(making, 'a', () => true, create, done, vi.fn());
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('forgets a make that failed, tells the error, and tries again at the next ask', async () => {
    const making: Making = new Map();
    const failed = vi.fn();
    makeOnce(making, 'a', never, () => Promise.reject(new Error('no')), vi.fn(), failed);
    await making.get('a');
    expect(failed).toHaveBeenCalledTimes(1);
    // Nothing is left under way, so nothing waits for it.
    expect(making.size).toBe(0);
    const create = vi.fn(() => Promise.resolve('view'));
    makeOnce(making, 'a', never, create, vi.fn(), failed);
    expect(create).toHaveBeenCalledTimes(1);
  });
});
