/**
 * How the gameplay of a new video looks by the player's settings: the skin, the cursor, and what
 * is ignored of the beatmap's own look. A new project's playfield clips and game sound clips each
 * take a copy of it once; a layout preset's skin part takes the same.
 */

import type { PlayfieldSeed } from '@ord/core/edit';
import type { Prefs } from './prefs.ts';

/** What the playfield clips and game sound clips of a new video start with, by the player's settings. */
export function playfieldSeed(
  prefs: Pick<Prefs, 'skinId' | 'playback' | 'showHit300'>,
): PlayfieldSeed {
  return {
    look: {
      skinId: prefs.skinId,
      cursorSize: prefs.playback.cursorSize,
      automaticCursorSize: prefs.playback.automaticCursorSize,
      hideHit300: !prefs.showHit300,
      ignoreBeatmapColours: prefs.playback.ignoreBeatmapColours,
      ignoreBeatmapSkin: prefs.playback.ignoreBeatmapSkin,
    },
    ignoreBeatmapHitsounds: prefs.playback.ignoreBeatmapHitsounds,
  };
}
