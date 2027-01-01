import { fail, list, object, oneOf } from '../field-checks.ts';
import type { Fields } from '../field-checks.ts';

/** What is kept for the second play of a video of two, in an `others` like a time line's: its one entry. */
export function checkSecondPlay(value: unknown, path: string, keys: readonly string[]): Fields {
  const entries = list(value, path, 1);
  if (entries.length === 0) fail(path, 'a list with the second play');
  const fields = object(entries[0], `${path}[0]`, ['play', ...keys]);
  oneOf(fields.play, `${path}[0].play`, [2]);
  return fields;
}
