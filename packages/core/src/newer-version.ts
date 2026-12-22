import { isPlainObject } from './field-checks.ts';

/** What is told of `what` ("This project") when its file is of a later format than this version reads. */
export function madeByNewer(what: string): string {
  return `${what} was made by a newer version of osu-replay-director. Update the app to open it.`;
}

/** Whether `value`, the parsed JSON of a file, is `format` in a later version than `version`. */
export function isNewerFile(value: unknown, format: string, version: number): boolean {
  return isPlainObject(value) && value.format === format && isLaterVersion(value.version, version);
}

/** Whether `value`, the version a file gives, is later than `version`. */
export function isLaterVersion(value: unknown, version: number): boolean {
  return typeof value === 'number' && Number.isInteger(value) && value > version;
}
