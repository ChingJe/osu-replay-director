/**
 * The skin and gameplay look a playback is loaded with. The player draws the project: the
 * playback is loaded with the look of the project's first drawn playfield clip and the project's
 * intro skip, whether the studio is open
 * or not. An Auto play is played with the project's mods and cursor. The other playfield clips'
 * skins are loaded beside it (`PlayerPlays`), and what is drawn only (the cursor, the 300s, the
 * background's dimming) is the clip's at each moment of the play. Pure.
 */

import { skinEnvironmentOf } from '@ord/core/edit';
import type { AutoSettings } from '../prefs/prefs.ts';
import type { LoadLook, OtherPlayWanted, ProjectLook } from '../project/load-look.ts';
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
      // Each game sound clip chooses its own (`PlayerSounds`); the playback's own player has the beatmap's.
      ignoreBeatmapHitsounds: false,
    },
  };
}

/**
 * The options with the project's other plays, `others`.
 */
export function withProjectPlays(
  options: PlaybackOptions,
  { others }: { readonly others: readonly OtherPlayWanted[] },
): PlaybackOptions {
  return { ...options, others };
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
  options: Pick<PlaybackOptions, 'target' | 'playback' | 'replay' | 'auto' | 'others'>,
): LoadLook {
  const { playback } = options;
  return {
    skinId: options.target.skinId,
    ignoreBeatmapSkin: playback.ignoreBeatmapSkin,
    ignoreBeatmapColours: playback.ignoreBeatmapColours,
    skipIntro: playback.skipIntro,
    autoMods: options.replay === null ? options.auto.mods : [],
    others: (options.others ?? []).map(({ replay, look }) => ({
      hash: replay.hash,
      ...skinEnvironmentOf(look),
    })),
  };
}
