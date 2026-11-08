/**
 * How the gameplay of a video looks by the player's settings: the background dim, the cursor,
 * and what is ignored of the beatmap's own look. The export job, the studio's preview and a
 * layout preset's skin part all take it from the prefs the same way.
 */

import type { GameplayLook } from '@ord/core';
import type { Prefs } from './prefs.ts';

/** How the gameplay of a video looks by the player's settings. */
export function gameplayLook(prefs: Pick<Prefs, 'playback' | 'showHit300'>): GameplayLook {
  return {
    backgroundDim: prefs.playback.backgroundDim / 100,
    cursorSize: prefs.playback.cursorSize,
    automaticCursorSize: prefs.playback.automaticCursorSize,
    hideHit300: !prefs.showHit300,
    skipIntro: prefs.playback.skipIntro,
    ignoreBeatmapHitsounds: prefs.playback.ignoreBeatmapHitsounds,
    ignoreBeatmapColours: prefs.playback.ignoreBeatmapColours,
    ignoreBeatmapSkin: prefs.playback.ignoreBeatmapSkin,
  };
}
