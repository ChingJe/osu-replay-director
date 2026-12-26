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

export const TEMPORARY_MARK = '.ord-tmp-';

/** How many hexadecimal digits {@link temporaryDigits} gives. */
export const TEMPORARY_DIGITS = 12;

/** What {@link temporaryBeside} ends a name with. */
export const TEMPORARY_ENDING = new RegExp(
  `${TEMPORARY_MARK.replaceAll('.', '\\.')}[0-9a-f]{${TEMPORARY_DIGITS}}$`,
);

export const temporaryDigits = (): string => randomBytes(TEMPORARY_DIGITS / 2).toString('hex');

export function temporaryBeside(target: string): string {
  const ending = TEMPORARY_MARK + temporaryDigits();
  return path.join(path.dirname(target), fittingName(path.basename(target), ending));
}
