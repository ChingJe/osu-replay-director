/**
 * The inspection of a file that was not looked at: a dropped path that is not a local file, a
 * folder, or a file that could not be read. It is `refused` with a sentence for the user and has
 * no token, so nothing can be imported from it.
 */

import path from 'node:path';
import type { MediaInspection, MediaJudgePrefs } from '@ord/core';

/** The inspection of `file` that says `refusal` and nothing else. */
export function refusedInspection(
  file: string,
  prefs: Pick<MediaJudgePrefs, 'quality'>,
  refusal: string,
): MediaInspection {
  return {
    token: '',
    // Either platform's separators: the name is for the user.
    name: path.win32.basename(file),
    displayPath: file,
    bytes: 0,
    kind: 'other',
    libraryKind: null,
    durationMs: null,
    shown: null,
    sounds: [],
    facts: [],
    outcome: 'refused',
    blockedBy: null,
    refusal,
    conversion: null,
    linkable: false,
    stillWriting: false,
    defaults: { store: 'copy', sounds: { tracks: [], mix: false }, quality: prefs.quality },
    freeBytes: 0,
    existing: null,
  };
}
