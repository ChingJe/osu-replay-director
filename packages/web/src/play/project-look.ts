/**
 * The skin and gameplay look a playback is loaded with. The player outside the studio uses the
 * player's settings; while the studio is open the video is the project, so the playback is loaded
 * with the project's skin and gameplay look instead (see `mountPlayback`). Pure.
 */

import type { GameplayLook } from '@ord/core';
import type { PlaybackPrefs } from '../prefs/export-prefs.ts';
import { gameplayLook } from '../prefs/gameplay-look.ts';
import type { PlaybackOptions } from './playback-types.ts';

/** What of a project the playback is loaded with. */
interface ProjectSkin {
  readonly skinId: string;
  readonly gameplay: GameplayLook;
}

/** `playback` with the gameplay look `look` in place of the settings' (the audio offset stays the player's). */
function playbackWithGameplay(playback: PlaybackPrefs, look: GameplayLook): PlaybackPrefs {
  return {
    ...playback,
    backgroundDim: look.backgroundDim * 100,
    cursorSize: look.cursorSize,
    automaticCursorSize: look.automaticCursorSize,
    skipIntro: look.skipIntro,
    ignoreBeatmapHitsounds: look.ignoreBeatmapHitsounds,
    ignoreBeatmapColours: look.ignoreBeatmapColours,
    ignoreBeatmapSkin: look.ignoreBeatmapSkin,
  };
}

/** The options a playback is loaded with while the studio is open: `project`'s skin and gameplay look. */
export function withProjectLook(options: PlaybackOptions, project: ProjectSkin): PlaybackOptions {
  return {
    ...options,
    target: { ...options.target, skinId: project.skinId },
    showHit300: !project.gameplay.hideHit300,
    playback: playbackWithGameplay(options.playback, project.gameplay),
  };
}

/** Whether two sets of options load a playback with the same skin and gameplay look. */
export function sameLook(a: PlaybackOptions, b: PlaybackOptions): boolean {
  const key = (options: PlaybackOptions): string =>
    JSON.stringify([
      options.target.skinId,
      gameplayLook({ playback: options.playback, showHit300: options.showHit300 }),
    ]);
  return key(a) === key(b);
}
