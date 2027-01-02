// The inspection of a file that was not looked at (not a local file, a folder, unreadable): refused
// with a sentence for the user and no token, so that nothing can be imported from it.

import path from 'node:path';
import type { MediaInspection, MediaJudgePrefs } from '@ord/core';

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
