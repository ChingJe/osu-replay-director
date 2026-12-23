import { OrdError } from '../errors.ts';

/** What the action that failed did to files, which decides how the refusal is worded. */
export type FileAccess = 'read' | 'write' | 'both';

/** What is said of the file refused, for the kind of access the action made. */
const REFUSED: Readonly<Record<FileAccess, string>> = {
  read: 'could not be read (permission denied)',
  write: 'could not be written (permission denied or a read-only folder)',
  both: 'could not be read or written (permission denied or a read-only folder)',
};

/** Windows gives these also for a file another program holds open. */
const REFUSED_ON_WINDOWS: Readonly<Record<FileAccess, string>> = {
  read: 'could not be read (permission denied, or it is open in another program)',
  write:
    'could not be written (permission denied, a read-only folder, or it is open in another program)',
  both: 'could not be read or written (permission denied, a read-only folder, or it is open in another program)',
};

const PLACE: Readonly<Record<FileAccess, string>> = {
  read: 'A file',
  write: 'The folder',
  both: 'A file or its folder',
};

/** A drive that was taken out or fails, or a network folder that does not answer. */
const UNREACHABLE: ReadonlySet<unknown> = new Set([
  'EIO',
  'ENXIO',
  'ENODEV',
  'ENOTCONN',
  'EHOSTDOWN',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'ETIMEDOUT',
  'ESTALE',
]);

export interface FailureWords {
  /** What cannot be reached, as a sentence starts: "The folder for videos". */
  place?: string;
  /** The file that was refused or is open elsewhere, as a sentence starts; "A file" when absent. */
  file?: string;
  platform?: NodeJS.Platform;
}

/**
 * The error for a failure of the file system while reading or writing files, with `done` saying
 * in words what was left undone ("nothing was imported") and `access` whether the action only
 * reads, only writes or does both (an import reads the file and writes the library); null for any
 * other failure. The one place that decides which errors the user is told about and how, so that
 * every part of the app words them alike. A refused read has the code of a refused write: the code
 * says only that the file system refused. A missing file of an action that only reads is null: the
 * caller knows what a file that is not there means.
 */
export function filesystemFailure(
  error: unknown,
  done: string,
  access: FileAccess,
  words: FailureWords = {},
): OrdError | null {
  const code = (error as NodeJS.ErrnoException | null)?.code;
  const file = words.file ?? 'A file';
  if (code === 'ENOSPC') {
    return new OrdError('NO_SPACE', `The drive ran out of space; ${done}.`, error);
  }
  if (code === 'EBUSY') {
    return new OrdError(
      'IN_USE',
      `${file} is open in another program; ${done}. Close it there, then try again.`,
      error,
    );
  }
  if (code === 'EACCES' || code === 'EPERM' || code === 'EROFS') {
    const windows = (words.platform ?? process.platform) === 'win32' && code !== 'EROFS';
    const refused = (windows ? REFUSED_ON_WINDOWS : REFUSED)[access];
    return new OrdError('WRITE_FAILED', `${file} ${refused}; ${done}.`, error);
  }
  if (UNREACHABLE.has(code) || (code === 'ENOENT' && access !== 'read')) {
    return unreachable(words.place ?? PLACE[access], done, error);
  }
  return null;
}

export function unreachable(place: string, done: string, cause?: unknown): OrdError {
  return new OrdError(
    'FOLDER_UNREACHABLE',
    `${place} cannot be reached; ${done}. Check that its drive is connected, then try again.`,
    cause,
  );
}
