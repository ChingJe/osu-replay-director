import { OrdError } from '../errors.ts';
import { isLockError } from './file-locks.ts';

/**
 * The error for a file that could not be opened to be read: IN_USE when another program holds it
 * (on Windows a sharing violation, which waiting for the program to let go can fix), NOT_FOUND
 * for every other reason. The message never contains the path.
 */
export function unreadableFile(error: unknown): OrdError {
  if (isLockError(error)) {
    return new OrdError(
      'IN_USE',
      'That file is in use by another program. Close it and try again.',
      error,
    );
  }
  return new OrdError('NOT_FOUND', 'That file could not be read.', error);
}
