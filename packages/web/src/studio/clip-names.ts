/** How the studio names the clips of the time line and writes times and lengths. */

import type { SceneClipScene } from '@ord/core';

const SCENE_CLIP_NAMES: Readonly<Record<SceneClipScene, string>> = {
  playerCard: 'Player card',
  beatmapCard: 'Beatmap card',
  results: 'Results',
};

/** The name of an intro or outro clip. */
export function sceneClipName(scene: SceneClipScene): string {
  return SCENE_CLIP_NAMES[scene];
}

/** A time to the tenth of a second: `1:05.3` (negative times with a minus). */
export function formatTenths(ms: number): string {
  const sign = ms < 0 ? '-' : '';
  const tenths = Math.round(Math.abs(ms) / 100);
  const minutes = Math.floor(tenths / 600);
  const rest = tenths % 600;
  return `${sign}${minutes}:${String(Math.floor(rest / 10)).padStart(2, '0')}.${rest % 10}`;
}

/** A time to the second: `1:05`. */
export function formatSeconds(ms: number): string {
  const seconds = Math.round(Math.abs(ms) / 1000);
  const sign = ms < 0 && seconds > 0 ? '-' : '';
  return `${sign}${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/** A length: `12.5 s` under a minute, `1:05` from one. */
export function formatLength(ms: number): string {
  return Math.abs(ms) < 60_000 ? `${(ms / 1000).toFixed(1)} s` : formatSeconds(ms);
}
