/**
 * The skin and gameplay look a playback is loaded with. The player outside the studio uses the
 * player's settings; while the studio is open the video is the project, so the playback is loaded
 * with the skin of the project's first playfield clip and the project's intro skip instead (see
 * `mountPlayback`). An Auto play is played with the project's mods always, and with its cursor in the
 * studio. The other playfield clips' skins are loaded by the studio's preview, one for each
 * skin environment. Pure.
 */

import { DEFAULT_SKIN_ID } from '@ord/core';
import type { SkinInfo } from '@ord/core';
import { playfieldClipsOf, primaryPlayfieldLook } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import type { AutoSettings } from '../prefs/prefs.ts';
import type { LoadLook } from '../project/load-look.ts';
import type { PlaybackOptions } from './playback-types.ts';

/** What of a project the playback is loaded with. */
interface ProjectSkin {
  readonly timeline: Pick<EditTimeline, 'video'>;
  readonly skipIntro: boolean;
}

/**
 * The options a playback is loaded with while the studio is open: the skin and the ignored parts
 * of the beatmap's look of the project's first playfield, and its intro skip. How the cursor and
 * the 300s are drawn stay the player's: every playfield clip draws with its own. The audio offset
 * and the background dim stay the player's too (the project's background is a clip).
 */
export function withProjectLook(options: PlaybackOptions, project: ProjectSkin): PlaybackOptions {
  const look = primaryPlayfieldLook(project.timeline);
  return {
    ...options,
    target: { ...options.target, skinId: look.skinId },
    playback: {
      ...options.playback,
      skipIntro: project.skipIntro,
      ignoreBeatmapColours: look.ignoreBeatmapColours,
      ignoreBeatmapSkin: look.ignoreBeatmapSkin,
    },
  };
}

/**
 * The options with the Auto play of the project `project` (null: a replay's, which has none). The
 * mods are always the project's: they set how long the play is, and the project's time line is
 * laid out for that. The cursor is the project's while the studio is open (`studio`), the
 * player's otherwise. A replay has no Auto play to change.
 */
export function withProjectAuto(
  options: PlaybackOptions,
  project: { readonly auto: AutoSettings | null },
  studio: boolean,
): PlaybackOptions {
  const { auto } = project;
  if (options.replay !== null || auto === null) return options;
  return { ...options, auto: studio ? auto : { ...options.auto, mods: auto.mods } };
}

/** The look `options` load a playback with. */
export function lookOfOptions(
  options: Pick<PlaybackOptions, 'target' | 'showHit300' | 'playback' | 'replay' | 'auto'>,
): LoadLook {
  const { playback } = options;
  return {
    skinId: options.target.skinId,
    ignoreBeatmapSkin: playback.ignoreBeatmapSkin,
    ignoreBeatmapColours: playback.ignoreBeatmapColours,
    ignoreBeatmapHitsounds: playback.ignoreBeatmapHitsounds,
    skipIntro: playback.skipIntro,
    cursorSize: playback.cursorSize,
    automaticCursorSize: playback.automaticCursorSize,
    hideHit300: !options.showHit300,
    autoMods: options.replay === null ? options.auto.mods : [],
  };
}

/**
 * The skin a project that names `skinId` falls back to when the library lacks it: the default
 * skin, with the name the library gives it; null when the library has `skinId`.
 */
function skinFallback(
  skins: readonly SkinInfo[],
  skinId: string,
): { skinId: string; name: string } | null {
  if (skins.some((skin) => skin.id === skinId)) return null;
  const fallback = skins.find((skin) => skin.id === DEFAULT_SKIN_ID);
  return { skinId: DEFAULT_SKIN_ID, name: fallback?.name ?? 'the default skin' };
}

/**
 * `timeline` with the default skin in every playfield clip whose skin the library lacks (the clips
 * that have one are not touched), with the name the library gives the default skin; null when no
 * playfield clip names a skin the library lacks.
 */
export function withSkinsRepaired(
  timeline: Readonly<EditTimeline>,
  skins: readonly SkinInfo[],
): { timeline: EditTimeline; name: string } | null {
  const missing = playfieldClipsOf(timeline).filter(
    (clip) => skinFallback(skins, clip.look.skinId) !== null,
  );
  if (missing.length === 0) return null;
  const repaired = structuredClone(timeline) as EditTimeline;
  const gone = new Set(missing.map((clip) => clip.id));
  for (const clip of playfieldClipsOf(repaired)) {
    if (gone.has(clip.id)) clip.look = { ...clip.look, skinId: DEFAULT_SKIN_ID };
  }
  return { timeline: repaired, name: skinFallback(skins, '')!.name };
}
