import { OrdError } from '../errors.ts';

/**
 * The error for a failure of the file system while reading or writing files (a full drive, a
 * refused permission or a read-only folder), with `done` saying in words what was left undone
 * ("nothing was imported"); null for any other failure. The one place that decides which errors
 * the user is told about and how, so that every part of the app words them alike.
 */
export function filesystemFailure(error: unknown, done: string): OrdError | null {
  const code = (error as NodeJS.ErrnoException | null)?.code;
  if (code === 'ENOSPC') {
    return new OrdError('NO_SPACE', `The drive ran out of space; ${done}.`, error);
  }
  if (code === 'EACCES' || code === 'EPERM' || code === 'EROFS') {
    return new OrdError(
      'WRITE_FAILED',
      `A file could not be read or written (permission denied or a read-only folder); ${done}.`,
      error,
    );
  }
  return null;
}
