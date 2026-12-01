import { OrdError } from '../errors.ts';

/** What the action that failed did to files, which decides how the refusal is worded. */
export type FileAccess = 'read' | 'write' | 'both';

/** The refusal in words, for the kind of access the action made. */
const REFUSED: Readonly<Record<FileAccess, string>> = {
  read: 'A file could not be read (permission denied)',
  write: 'A file could not be written (permission denied or a read-only folder)',
  both: 'A file could not be read or written (permission denied or a read-only folder)',
};

/**
 * The error for a failure of the file system while reading or writing files (a full drive, a
 * refused permission or a read-only folder), with `done` saying in words what was left undone
 * ("nothing was imported") and `access` whether the action only reads, only writes or does both
 * (an import reads the file and writes the library); null for any other failure. The one place
 * that decides which errors the user is told about and how, so that every part of the app words
 * them alike. A refused read has the code of a refused write: the code says only that the file
 * system refused.
 */
export function filesystemFailure(
  error: unknown,
  done: string,
  access: FileAccess,
): OrdError | null {
  const code = (error as NodeJS.ErrnoException | null)?.code;
  if (code === 'ENOSPC') {
    return new OrdError('NO_SPACE', `The drive ran out of space; ${done}.`, error);
  }
  if (code === 'EACCES' || code === 'EPERM' || code === 'EROFS') {
    return new OrdError('WRITE_FAILED', `${REFUSED[access]}; ${done}.`, error);
  }
  return null;
}
