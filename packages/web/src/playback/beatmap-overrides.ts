/**
 * What the beatmap contributes to a playback besides its objects, after the Playback settings
 * that ignore it, as osu!'s own "beatmap hitsounds" and "beatmap colours" switches do: its
 * folder's hit sound samples, and its `[Colours]`. Pure.
 */

import type { BeatmapColours, BeatmapSetManifest } from '@ord/core';
import type { PlaybackPrefs } from '../export-prefs.ts';

type Overrides = Pick<PlaybackPrefs, 'ignoreBeatmapHitsounds' | 'ignoreBeatmapColours'>;

/** The beatmap's `[Colours]` to play with: none (the skin's apply) when they are ignored. */
export function playedBeatmapColours(colours: BeatmapColours, look: Overrides): BeatmapColours {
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
  look: Overrides,
): BeatmapSetManifest | null {
  return look.ignoreBeatmapHitsounds ? null : manifest;
}

/** Whether going from the settings `before` to `after` changes what a playback loads. */
export function overridesChanged(before: Overrides, after: Overrides): boolean {
  return (
    before.ignoreBeatmapHitsounds !== after.ignoreBeatmapHitsounds ||
    before.ignoreBeatmapColours !== after.ignoreBeatmapColours
  );
}
