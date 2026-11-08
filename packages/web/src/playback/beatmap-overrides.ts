/**
 * What the beatmap contributes to a playback besides its objects, after the Playback settings
 * that ignore it, as osu!'s own "beatmap skins", "beatmap hitsounds" and "beatmap colours"
 * switches do: its folder's skin images, its folder's samples, and its `[Colours]`. Pure.
 */

import type { BeatmapColours, BeatmapSetManifest } from '@ord/core';
import type { PlaybackPrefs } from '../prefs/export-prefs.ts';

type Overrides = Pick<
  PlaybackPrefs,
  'ignoreBeatmapHitsounds' | 'ignoreBeatmapColours' | 'ignoreBeatmapSkin'
>;

/** The beatmap's `[Colours]` to play with: none (the skin's apply) when they are ignored. */
export function playedBeatmapColours(
  colours: BeatmapColours,
  look: Pick<Overrides, 'ignoreBeatmapColours'>,
): BeatmapColours {
  return look.ignoreBeatmapColours
    ? { combo: [], sliderBorder: null, sliderTrackOverride: null }
    : colours;
}

/**
 * The set whose folder's samples play: none when they are ignored, so that every hit sound is
 * the skin's (custom sample indexes act as index 0, custom sample files are left out).
 */
export function playedSampleFolder(
  manifest: BeatmapSetManifest,
  look: Pick<Overrides, 'ignoreBeatmapHitsounds'>,
): BeatmapSetManifest | null {
  return look.ignoreBeatmapHitsounds ? null : manifest;
}

/**
 * The set whose folder's skin images are drawn before the skin's: none when they are ignored.
 * The folder's sounds are not part of it: they follow the hitsounds switch, as in osu!lazer
 * (`BeatmapSkinProvidingContainer` gates sample lookups on "beatmap hitsounds" alone).
 */
export function playedSkinFolder(
  manifest: BeatmapSetManifest,
  look: Pick<Overrides, 'ignoreBeatmapSkin'>,
): BeatmapSetManifest | null {
  return look.ignoreBeatmapSkin ? null : manifest;
}

/** Whether going from the settings `before` to `after` changes what a playback loads. */
export function overridesChanged(before: Overrides, after: Overrides): boolean {
  return (
    before.ignoreBeatmapHitsounds !== after.ignoreBeatmapHitsounds ||
    before.ignoreBeatmapColours !== after.ignoreBeatmapColours ||
    before.ignoreBeatmapSkin !== after.ignoreBeatmapSkin
  );
}
