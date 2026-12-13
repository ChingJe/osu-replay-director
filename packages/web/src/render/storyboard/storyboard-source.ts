/**
 * A beatmap's storyboard ready to draw: the decoded storyboard of the difficulty and its set's
 * `.osb`, and the pictures it names, read from the set's files. A set without an `.osb` (one
 * imported before storyboards were kept) simply has the storyboard of the `.osu` alone.
 */

import {
  decodeStoryboard,
  hasEpilepsyWarning,
  storyboardFileName,
  storyboardReplacesBackground,
} from '@ord/core';
import type { Beatmap, BeatmapSetManifest, Storyboard } from '@ord/core';
import { beatmapSetFileUrlByName } from '../../library/files.ts';
import { StoryboardTextures } from './storyboard-textures.ts';

export interface StoryboardSource {
  readonly storyboard: Storyboard;
  readonly textures: StoryboardTextures;
  /** Whether the storyboard draws the beatmap's background picture itself (its clip then stands on black over the whole frame). */
  readonly replacesBackground: boolean;
  /** Whether the beatmap asks for the flashing lights warning. */
  readonly flashingLights: boolean;
}

/**
 * The storyboard of a difficulty; null when it has nothing to draw. Never rejects: a storyboard
 * that cannot be read is no storyboard (the play goes on without it).
 */
export async function loadStoryboardSource(input: {
  readonly osuText: string;
  readonly parsed: Beatmap;
  readonly manifest: BeatmapSetManifest;
  readonly fetchText: (url: string) => Promise<string>;
}): Promise<StoryboardSource | null> {
  const { parsed, manifest } = input;
  try {
    const osbName = storyboardFileName({
      artist: parsed.metadata.artist,
      title: parsed.metadata.title,
      creator: parsed.metadata.creator,
      audioFilename: parsed.general.audioFilename,
    });
    const osbUrl = beatmapSetFileUrlByName(manifest, osbName);
    const osb = osbUrl === null ? null : await input.fetchText(osbUrl).catch(() => null);
    const storyboard = decodeStoryboard(input.osuText, osb);
    if (!storyboard.hasVisuals) return null;
    return {
      storyboard,
      textures: new StoryboardTextures((path) => beatmapSetFileUrlByName(manifest, path)),
      flashingLights: hasEpilepsyWarning(input.osuText),
      replacesBackground: storyboardReplacesBackground(
        storyboard,
        parsed.events.background?.filename,
      ),
    };
  } catch (error) {
    console.error(error);
    return null;
  }
}
