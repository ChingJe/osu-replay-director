import { randomBytes } from 'node:crypto';
import path from 'node:path';

/** The most bytes a file name has on Linux (NAME_MAX); Windows and its 255 UTF-16 units allow more. */
const MAX_NAME_BYTES = 255;

/** `name` followed by `ending`, with the end of `name` cut off when a file name cannot be as long. */
export function fittingName(name: string, ending: string): string {
  let kept = '';
  let bytes = Buffer.byteLength(ending);
  for (const character of name) {
    bytes += Buffer.byteLength(character);
    if (bytes > MAX_NAME_BYTES) break;
    kept += character;
  }
  return kept + ending;
}

/** A new name in the folder of `target`, for the file that is to take its place. */
export function temporaryBeside(target: string): string {
  const ending = `.ord-tmp-${randomBytes(6).toString('hex')}`;
  return path.join(path.dirname(target), fittingName(path.basename(target), ending));
}
