import { describe, expect, it } from 'vitest';
import { isLockError, retryWhileLocked } from '../src/fs/file-locks.ts';

const error = (code: string) => Object.assign(new Error(code), { code });

describe('isLockError', () => {
  it('treats EBUSY as a lock everywhere and EPERM/EACCES only on Windows', () => {
    expect(isLockError(error('EBUSY'), 'linux')).toBe(true);
    expect(isLockError(error('EPERM'), 'win32')).toBe(true);
    expect(isLockError(error('EACCES'), 'win32')).toBe(true);
    expect(isLockError(error('EPERM'), 'linux')).toBe(false);
    expect(isLockError(error('EACCES'), 'darwin')).toBe(false);
    expect(isLockError(error('ENOENT'), 'win32')).toBe(false);
    expect(isLockError(null, 'win32')).toBe(false);
  });
});

describe('retryWhileLocked', () => {
  /** An action that fails with `codes` in turn, then succeeds; `calls` counts its runs. */
  function failing(...codes: string[]) {
    const state = { calls: 0 };
    const action = () => {
      const code = codes[state.calls++];
      return code === undefined ? Promise.resolve('done') : Promise.reject(error(code));
    };
    return { state, action };
  }

  it('retries a lock until the action succeeds', async () => {
    const { state, action } = failing('EBUSY', 'EBUSY');
    await expect(retryWhileLocked(action, { delaysMs: [0, 0, 0] })).resolves.toBe('done');
    expect(state.calls).toBe(3);
  });

  it('throws the last lock once the waits run out', async () => {
    const { state, action } = failing('EBUSY', 'EBUSY', 'EBUSY');
    await expect(retryWhileLocked(action, { delaysMs: [0, 0] })).rejects.toThrow('EBUSY');
    expect(state.calls).toBe(3);
  });

  it('passes on any other error at once', async () => {
    const { state, action } = failing('EBUSY', 'ENOENT');
    await expect(retryWhileLocked(action, { delaysMs: [0, 0, 0] })).rejects.toThrow('ENOENT');
    expect(state.calls).toBe(2);
  });

  it('asks isLocked which errors to retry', async () => {
    const { state, action } = failing('EBUSY');
    const options = { delaysMs: [0], isLocked: () => false };
    await expect(retryWhileLocked(action, options)).rejects.toThrow('EBUSY');
    expect(state.calls).toBe(1);
  });
});
