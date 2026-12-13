/**
 * A beatmap's storyboard ready to draw: the decoded storyboard of the difficulty and its set's
 * `.osb`, and the pictures it names, read from the set's files. A set without an `.osb` (one
 * imported before storyboards were kept) simply has the storyboard of the `.osu` alone.
 */

import {
  decodeStoryboard,
  hasEpilepsyWarning,
  storyboardContents,
  storyboardFileName,
  storyboardReplacesBackground,
} from '@ord/core';
import type { Beatmap, BeatmapSetManifest, Storyboard, StoryboardContents } from '@ord/core';
import { beatmapSetFileUrlByName } from '../../library/files.ts';
import { StoryboardTextures } from './storyboard-textures.ts';

export interface StoryboardSource {
  readonly storyboard: Storyboard;
  /** What it holds for the clips: pictures behind and in front of the objects, and samples. */
  readonly contents: StoryboardContents;
  readonly textures: StoryboardTextures;
  /** Whether the storyboard draws the beatmap's background picture itself (its clip then stands on black over the whole frame). */
  readonly replacesBackground: boolean;
  /** Whether the beatmap asks for the flashing lights warning. */
  readonly flashingLights: boolean;
}

/**
 * The storyboard of a difficulty; null when it has nothing to draw or play. Never rejects: a
 * storyboard that cannot be read is no storyboard (the play goes on without it).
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
    const contents = storyboardContents(storyboard);
    if (!contents.back && !contents.front && contents.samples.length === 0) return null;
    return {
      storyboard,
      contents,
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
