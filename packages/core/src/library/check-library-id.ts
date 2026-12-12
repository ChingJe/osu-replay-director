/** The strict check of a library id in stored or incoming data. */

import { fail, text } from '../field-checks.ts';
import { parseLibraryId } from './ids.ts';

/** Longest library id or path accepted. */
const MAX_ID_LENGTH = 512;

export function checkLibraryId(value: unknown, path: string): void {
  if (parseLibraryId(text(value, path, MAX_ID_LENGTH)) === null) fail(path, 'a library id');
}
