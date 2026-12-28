/** What a playback is loaded with besides its beatmap, and comparing two of them. */

import { playsOfProject } from '@ord/core';
import type { AppliedMod, ProjectPlay, ReplayPlay } from '@ord/core';
import {
  DEFAULT_PLAYFIELD_SEED,
  OTHER_PLAYS,
  primaryPlayfieldLook,
  storedPlayfieldSeed,
} from '@ord/core/edit';
import type { EditTimeline, OtherPlay, PlayfieldLook, SkinEnvironment } from '@ord/core/edit';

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
  readonly skipIntro: boolean;
  /** The mods an Auto play is played with; none for a replay (whose file says). */
  readonly autoMods: readonly AppliedMod[];
  /** The plays loaded beside the first, in the order of their numbers. */
  readonly others: readonly OtherLoadLook[];
}

/** The replay of another play, by its hash, and what it is loaded with. */
export type OtherLoadLook = SkinEnvironment & { readonly hash: string };

/** Whether two looks load a playback the same way (the values are compared as they are). */
export function sameLook(a: LoadLook, b: LoadLook): boolean {
  return (
    a.skinId === b.skinId &&
    a.ignoreBeatmapSkin === b.ignoreBeatmapSkin &&
    a.ignoreBeatmapColours === b.ignoreBeatmapColours &&
    a.skipIntro === b.skipIntro &&
    JSON.stringify(a.autoMods) === JSON.stringify(b.autoMods) &&
    JSON.stringify(a.others) === JSON.stringify(b.others)
  );
}

/** What of a project a playback is loaded with. */
export interface ProjectLook {
  /** How the first drawn playfield clip draws the play: what the playback is loaded with. */
  readonly primary: Readonly<PlayfieldLook>;
  readonly skipIntro: boolean;
}

/** The look of the project whose time line is `timeline`, with the intro skip it has. */
export function projectLookOf(
  timeline: Pick<EditTimeline, 'video'>,
  skipIntro: boolean,
): ProjectLook {
  return {
    primary: primaryPlayfieldLook(timeline, 1),
    skipIntro,
  };
}

/** A play besides the first a project is made for, and the look it is loaded with. */
export interface OtherPlayWanted {
  readonly play: OtherPlay;
  readonly replay: ReplayPlay;
  readonly look: Readonly<PlayfieldLook>;
}

/** The other plays of a project whose first is `first`; `timeline` may be one that was not checked. */
export function otherPlaysOf(first: ProjectPlay, timeline: unknown): OtherPlayWanted[] {
  const plays = playsOfProject(first, { timeline });
  if ('problem' in plays) return [];
  return plays.slice(1).flatMap((replay, index) => {
    const play = OTHER_PLAYS[index]!;
    if (replay.kind !== 'replay') return [];
    return [
      { play, replay, look: storedPlayfieldSeed(timeline, DEFAULT_PLAYFIELD_SEED, play).look },
    ];
  });
}
