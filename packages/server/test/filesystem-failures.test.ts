/**
 * The one mapping of file system errors to the failures the user is told about
 * (`filesystemFailure`), and what the parts that use it make of it: a failed video write.
 */
import { describe, expect, it } from 'vitest';
import { OrdError } from '../src/errors.ts';
import { writeFailure } from '../src/export/active-job.ts';
import { filesystemFailure } from '../src/fs/failures.ts';

const errno = (code: string): Error => Object.assign(new Error(`${code}: injected`), { code });

describe('filesystemFailure', () => {
  it('tells a full drive, with what was left undone', () => {
    const cause = errno('ENOSPC');
    const failure = filesystemFailure(cause, 'nothing was moved', 'both');
    expect(failure).toBeInstanceOf(OrdError);
    expect(failure).toMatchObject({
      code: 'NO_SPACE',
      message: 'The drive ran out of space; nothing was moved.',
      cause,
    });
  });

  const REFUSED = [
    ['read', 'A file could not be read (permission denied); nothing was imported.'],
    [
      'write',
      'A file could not be written (permission denied or a read-only folder); nothing was imported.',
    ],
    [
      'both',
      'A file could not be read or written (permission denied or a read-only folder); nothing was imported.',
    ],
  ] as const;

  it.each(
    REFUSED.flatMap(([access, message]) =>
      ['EACCES', 'EPERM', 'EROFS'].map((code) => [code, access, message] as const),
    ),
  )('tells a refused permission for %s of an action that does %s', (code, access, message) => {
    expect(filesystemFailure(errno(code), 'nothing was imported', access)).toMatchObject({
      code: 'WRITE_FAILED',
      message,
    });
  });

  it.each([errno('ENOENT'), errno('EIO'), new Error('plain'), null, undefined, 'ENOSPC'])(
    'leaves any other failure to the caller (%s)',
    (error) => {
      expect(filesystemFailure(error, 'nothing was done', 'both')).toBeNull();
    },
  );
});

describe('a video that cannot be written', () => {
  it('uses the same words as the other failures, and keeps an error that is already told', () => {
    expect(writeFailure(errno('ENOSPC'))).toMatchObject({
      code: 'NO_SPACE',
      message: 'The drive ran out of space; the video could not be written.',
    });
    expect(writeFailure(errno('EACCES'))).toMatchObject({ code: 'WRITE_FAILED' });
    expect(writeFailure(errno('EIO'))).toMatchObject({
      code: 'INTERNAL',
      message: 'The video could not be written.',
    });
    const told = new OrdError('BAD_REQUEST', 'already');
    expect(writeFailure(told)).toBe(told);
  });
});
