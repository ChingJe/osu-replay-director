/**
 * The skin and gameplay look a playback is loaded with. The player outside the studio uses the
 * player's settings; while the studio is open the video is the project, so the playback is loaded
 * with the project's skin and gameplay look instead (see `mountPlayback`). Pure.
 */

import { DEFAULT_SKIN_ID, sameData } from '@ord/core';
import type { GameplayLook, SkinInfo } from '@ord/core';
import type { PlaybackPrefs } from '../prefs/export-prefs.ts';
import { gameplayLook } from '../prefs/gameplay-look.ts';
import type { PlaybackOptions } from './playback-types.ts';

/** What of a project the playback is loaded with. */
interface ProjectSkin {
  readonly skinId: string;
  readonly gameplay: GameplayLook;
}

/** `playback` with the gameplay look `look` in place of the settings' (the audio offset and the background dim stay the player's: the project's background is a clip). */
function playbackWithGameplay(playback: PlaybackPrefs, look: GameplayLook): PlaybackPrefs {
  return {
    ...playback,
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

/** What a playback is loaded with besides its beatmap: the skin and the gameplay look. */
export interface LoadLook {
  readonly skinId: string;
  readonly gameplay: GameplayLook;
}

/** The look `options` load a playback with (the player's settings). */
export function lookOfOptions(
  options: Pick<PlaybackOptions, 'target' | 'showHit300' | 'playback'>,
): LoadLook {
  return {
    skinId: options.target.skinId,
    gameplay: gameplayLook({ playback: options.playback, showHit300: options.showHit300 }),
  };
}

/** Whether two looks load a playback the same way (the values are compared as they are). */
export function sameLook(a: LoadLook, b: LoadLook): boolean {
  return a.skinId === b.skinId && sameData(a.gameplay, b.gameplay);
}

/**
 * The skin a project that names `skinId` falls back to when the library lacks it: the default
 * skin, with the name the library gives it; null when the library has `skinId`.
 */
export function skinFallback(
  skins: readonly SkinInfo[],
  skinId: string,
): { skinId: string; name: string } | null {
  if (skins.some((skin) => skin.id === skinId)) return null;
  const fallback = skins.find((skin) => skin.id === DEFAULT_SKIN_ID);
  return { skinId: DEFAULT_SKIN_ID, name: fallback?.name ?? 'the default skin' };
}
