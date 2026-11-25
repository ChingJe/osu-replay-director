import { describe, expect, it } from 'vitest';
import { unreadableFile } from '../src/fs/open-failure.ts';

const errno = (code: string): NodeJS.ErrnoException =>
  Object.assign(new Error(`${code}: simulated`), { code });

describe('unreadableFile', () => {
  it('says a file another program holds is in use', () => {
    const error = unreadableFile(errno('EBUSY'));
    expect(error.code).toBe('IN_USE');
    expect(error.message).not.toContain('simulated');
  });

  it('says a file that is not there cannot be read', () => {
    expect(unreadableFile(errno('ENOENT')).code).toBe('NOT_FOUND');
    expect(unreadableFile(errno('EISDIR')).code).toBe('NOT_FOUND');
  });

  it('maps permission errors by platform: a lock on Windows only', () => {
    const expected = process.platform === 'win32' ? 'IN_USE' : 'NOT_FOUND';
    expect(unreadableFile(errno('EPERM')).code).toBe(expected);
    expect(unreadableFile(errno('EACCES')).code).toBe(expected);
  });
});
