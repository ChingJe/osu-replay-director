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
    expect(
      filesystemFailure(errno(code), 'nothing was imported', access, { platform: 'linux' }),
    ).toMatchObject({ code: 'WRITE_FAILED', message });
  });

  it.each(['EACCES', 'EPERM'])(
    'says on Windows that %s may also be a file another program holds open',
    (code) => {
      const words = { platform: 'win32' } as const;
      expect(filesystemFailure(errno(code), 'nothing was saved', 'write', words)).toMatchObject({
        code: 'WRITE_FAILED',
        message:
          'A file could not be written (permission denied, a read-only folder, or it is open in another program); nothing was saved.',
      });
    },
  );

  it('tells a file another program holds open', () => {
    expect(filesystemFailure(errno('EBUSY'), 'nothing was saved', 'write')).toMatchObject({
      code: 'IN_USE',
      message:
        'A file is open in another program; nothing was saved. Close it there, then try again.',
    });
  });

  it('tells a drive or folder that is not there, by its name when it has one', () => {
    expect(filesystemFailure(errno('EIO'), 'nothing was imported', 'read')).toMatchObject({
      code: 'FOLDER_UNREACHABLE',
      message:
        'A file cannot be reached; nothing was imported. Check that its drive is connected, then try again.',
    });
    const words = { place: 'The library folder' };
    expect(
      filesystemFailure(errno('ENOENT'), 'the project was not saved', 'write', words),
    ).toMatchObject({
      code: 'FOLDER_UNREACHABLE',
      message:
        'The library folder cannot be reached; the project was not saved. Check that its drive is connected, then try again.',
    });
    expect(filesystemFailure(errno('ENOENT'), 'nothing was imported', 'both')).toMatchObject({
      code: 'FOLDER_UNREACHABLE',
    });
  });

  it('leaves a missing file of an action that only reads to the caller', () => {
    expect(filesystemFailure(errno('ENOENT'), 'nothing was imported', 'read')).toBeNull();
  });

  it.each([errno('EEXIST'), new Error('plain'), null, undefined, 'ENOSPC'])(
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
    expect(writeFailure(new Error('plain'))).toMatchObject({
      code: 'INTERNAL',
      message: 'The video could not be written.',
    });
    const told = new OrdError('BAD_REQUEST', 'already');
    expect(writeFailure(told)).toBe(told);
  });
});
