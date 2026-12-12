/** Checking how a playfield clip draws the play (`PlayfieldLook`). */

import { boolean, number, object } from '../field-checks.ts';
import { checkLibraryId } from '../library/check-library-id.ts';

/** The cursor sizes a look may have (1 is the skin's own). */
const CURSOR_SIZE_LIMITS = Object.freeze({ min: 0.5, max: 2 });

/** Throws at the first problem of `value` as a `PlayfieldLook`: every field is given and valid. */
export function checkPlayfieldLook(value: unknown, path: string): void {
  const fields = object(value, path, [
    'skinId',
    'cursorSize',
    'automaticCursorSize',
    'hideHit300',
    'ignoreBeatmapColours',
    'ignoreBeatmapSkin',
  ]);
  checkLibraryId(fields.skinId, `${path}.skinId`);
  number(fields.cursorSize, `${path}.cursorSize`, CURSOR_SIZE_LIMITS.min, CURSOR_SIZE_LIMITS.max);
  for (const key of [
    'automaticCursorSize',
    'hideHit300',
    'ignoreBeatmapColours',
    'ignoreBeatmapSkin',
  ] as const) {
    boolean(fields[key], `${path}.${key}`);
  }
}
