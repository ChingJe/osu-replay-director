import { isPlainObject } from './field-checks.ts';

export function madeByNewer(what: string): string {
  return `${what} was made by a newer version of osu-replay-director. Update the app to open it.`;
}

export function isNewerFile(value: unknown, format: string, version: number): boolean {
  return isPlainObject(value) && value.format === format && isLaterVersion(value.version, version);
}

export function isLaterVersion(value: unknown, version: number): boolean {
  return typeof value === 'number' && Number.isInteger(value) && value > version;
}
