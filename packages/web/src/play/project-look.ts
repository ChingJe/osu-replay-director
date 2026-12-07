/**
 * The skin and gameplay look a playback is loaded with. The player draws the project: the
 * playback is loaded with the look of the project's first drawn playfield clip, the hit sound
 * choice of its first game sound clip and the project's intro skip, whether the studio is open
 * or not. An Auto play is played with the project's mods and cursor. The other playfield clips'
 * skins are loaded beside it (`PlayerPlays`), and what is drawn only (the cursor, the 300s, the
 * background's dimming) is the clip's at each moment of the play. Pure.
 */

import { DEFAULT_SKIN_ID } from '@ord/core';
import type { SkinInfo, StyleRegistry } from '@ord/core';
import { clipSkinOf, skinClipsOf } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import type { AutoSettings } from '../prefs/prefs.ts';
import type { LoadLook, ProjectLook } from '../project/load-look.ts';
import type { PlaybackOptions } from './playback-types.ts';

/**
 * The options a playback is loaded with: the project's skin, what of the beatmap's look it
 * leaves out, how it draws the cursor and the 300s at the start and its intro skip. The audio
 * offset stays the player's (it is the computer's, not the video's).
 */
export function withProjectLook(options: PlaybackOptions, look: ProjectLook): PlaybackOptions {
  const { primary } = look;
  return {
    ...options,
    target: { ...options.target, skinId: primary.skinId },
    showHit300: !primary.hideHit300,
    playback: {
      ...options.playback,
      cursorSize: primary.cursorSize,
      automaticCursorSize: primary.automaticCursorSize,
      skipIntro: look.skipIntro,
      ignoreBeatmapColours: primary.ignoreBeatmapColours,
      ignoreBeatmapSkin: primary.ignoreBeatmapSkin,
      ignoreBeatmapHitsounds: look.ignoreHitsounds,
    },
  };
}

/**
 * The options with the Auto play of the project `project` (null: a replay's, which has none): its
 * mods set how long the play is, which the project's time line is laid out for, and its cursor is
 * what the playback shows. A replay has no Auto play to change.
 */
export function withProjectAuto(
  options: PlaybackOptions,
  project: { readonly auto: AutoSettings | null },
): PlaybackOptions {
  const { auto } = project;
  if (options.replay !== null || auto === null) return options;
  return { ...options, auto };
}

/** The look `options` load a playback with. */
export function lookOfOptions(
  options: Pick<PlaybackOptions, 'target' | 'playback' | 'replay' | 'auto'>,
): LoadLook {
  const { playback } = options;
  return {
    skinId: options.target.skinId,
    ignoreBeatmapSkin: playback.ignoreBeatmapSkin,
    ignoreBeatmapColours: playback.ignoreBeatmapColours,
    ignoreBeatmapHitsounds: playback.ignoreBeatmapHitsounds,
    skipIntro: playback.skipIntro,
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
 * `timeline` with the default skin in every clip that has a skin of its own (a playfield clip, a
 * failure effect, a game sound clip, an element that draws the skin's images, in `styles`) whose
 * skin the library lacks (the clips that have one are not touched), with the name the library
 * gives the default skin; null when no such clip names a skin the library lacks.
 */
export function withSkinsRepaired(
  timeline: Readonly<EditTimeline>,
  skins: readonly SkinInfo[],
  styles?: StyleRegistry,
): { timeline: EditTimeline; name: string } | null {
  const missing = skinClipsOf(timeline, styles).filter((clip) => {
    const skinId = clipSkinOf(clip, styles)?.skinId;
    return skinId !== undefined && skinFallback(skins, skinId) !== null;
  });
  if (missing.length === 0) return null;
  const repaired = structuredClone(timeline) as EditTimeline;
  const gone = new Set(missing.map((clip) => clip.id));
  for (const clip of skinClipsOf(repaired, styles)) {
    if (!gone.has(clip.id)) continue;
    if (clip.kind === 'playfield' || clip.kind === 'fail') {
      clip.look = { ...clip.look!, skinId: DEFAULT_SKIN_ID };
    } else clip.skinId = DEFAULT_SKIN_ID;
  }
  return { timeline: repaired, name: skinFallback(skins, '')!.name };
}
