/** What a playback is loaded with besides its beatmap, and comparing two of them. */

import type { AppliedMod } from '@ord/core';
import { primaryIgnoresHitsounds, primaryPlayfieldLook } from '@ord/core/edit';
import type { EditTimeline, PlayfieldLook } from '@ord/core/edit';

/**
 * What a playback is loaded with: the skin, what of the beatmap's own look is left out and where
 * the play starts (the intro skip). What is only drawn (the cursor's size, the 300s, the
 * background's dimming) is the playfield clip's at each moment of the play
 * (`GameRenderer.setPlayRouting`), so editing it never loads the playback again. An Auto play's
 * mods change its rules and its length, so they load it again; its cursor does not (the play is
 * worked out again in place, see `AutoOptions`).
 */
export interface LoadLook {
  readonly skinId: string;
  readonly ignoreBeatmapSkin: boolean;
  readonly ignoreBeatmapColours: boolean;
  /** Whether the live player's hit sounds leave out the beatmap's samples. */
  readonly ignoreBeatmapHitsounds: boolean;
  readonly skipIntro: boolean;
  /** The mods an Auto play is played with; none for a replay (whose file says). */
  readonly autoMods: readonly AppliedMod[];
}

/** Whether two looks load a playback the same way (the values are compared as they are). */
export function sameLook(a: LoadLook, b: LoadLook): boolean {
  return (
    a.skinId === b.skinId &&
    a.ignoreBeatmapSkin === b.ignoreBeatmapSkin &&
    a.ignoreBeatmapColours === b.ignoreBeatmapColours &&
    a.ignoreBeatmapHitsounds === b.ignoreBeatmapHitsounds &&
    a.skipIntro === b.skipIntro &&
    JSON.stringify(a.autoMods) === JSON.stringify(b.autoMods)
  );
}

/** What of a project a playback is loaded with. */
export interface ProjectLook {
  /** How the first drawn playfield clip draws the play: what the playback is loaded with. */
  readonly primary: Readonly<PlayfieldLook>;
  /** Whether the video's hit sounds leave out the beatmap's samples (the first game sound clip's choice). */
  readonly ignoreHitsounds: boolean;
  readonly skipIntro: boolean;
}

/** The look of the project whose time line is `timeline`, with the intro skip it has. */
export function projectLookOf(
  timeline: Pick<EditTimeline, 'video' | 'audio'>,
  skipIntro: boolean,
): ProjectLook {
  return {
    primary: primaryPlayfieldLook(timeline),
    ignoreHitsounds: primaryIgnoresHitsounds(timeline),
    skipIntro,
  };
}
