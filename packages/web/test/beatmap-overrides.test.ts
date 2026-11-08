import { describe, expect, it } from 'vitest';
import type { BeatmapColours, BeatmapSetManifest } from '@ord/core';
import { HitSoundFlags, SampleSet } from '@ord/core';
import { createSampleSources, hitSoundUrls } from '../src/audio/hitsounds.ts';
import { DEFAULT_PLAYBACK_PREFS } from '../src/prefs/export-prefs.ts';
import {
  overridesChanged,
  playedBeatmapColours,
  playedSampleFolder,
  playedSkinFolder,
} from '../src/playback/beatmap-overrides.ts';
import type { SkinResolver } from '../src/skin/types.ts';

const COLOURS: BeatmapColours = {
  combo: [{ r: 1, g: 2, b: 3 }],
  sliderBorder: { r: 4, g: 5, b: 6 },
  sliderTrackOverride: { r: 7, g: 8, b: 9 },
};
const MANIFEST: BeatmapSetManifest = {
  id: 'imported:set',
  files: { 'soft-hitclap2.wav': 'soft-hitclap2.wav', 'soft-hitnormal.wav': 'soft-hitnormal.wav' },
};
const SKIN = {
  ini: { general: { layeredHitSounds: true } },
  sample: (name: string) => `skin:${name}`,
} as unknown as SkinResolver;

describe("the Playback settings that ignore the beatmap's parts", () => {
  it("leaves out the beatmap's colours only when they are ignored", () => {
    expect(playedBeatmapColours(COLOURS, DEFAULT_PLAYBACK_PREFS)).toBe(COLOURS);
    expect(
      playedBeatmapColours(COLOURS, { ...DEFAULT_PLAYBACK_PREFS, ignoreBeatmapColours: true }),
    ).toEqual({ combo: [], sliderBorder: null, sliderTrackOverride: null });
  });

  it("plays the skin's samples for every index when the beatmap's are ignored", () => {
    const clap = {
      hitSound: HitSoundFlags.Clap,
      normalSet: SampleSet.Soft,
      additionSet: SampleSet.Soft,
      index: 2,
      volume: 100,
      filename: '',
    } as const;
    const urls = (ignore: boolean) =>
      hitSoundUrls(
        clap,
        createSampleSources(
          playedSampleFolder(MANIFEST, {
            ...DEFAULT_PLAYBACK_PREFS,
            ignoreBeatmapHitsounds: ignore,
          }),
          SKIN,
        ),
      );
    // The beatmap's custom index 2 clap; the normal sound has no index-2 file of its own.
    expect(urls(false)).toEqual([
      'skin:soft-hitnormal',
      expect.stringContaining('soft-hitclap2.wav'),
    ]);
    // The same additions and sample set, from the skin.
    expect(urls(true)).toEqual(['skin:soft-hitnormal', 'skin:soft-hitclap']);
  });

  it("leaves out the beatmap's skin elements only when they are ignored", () => {
    expect(playedSkinFolder(MANIFEST, DEFAULT_PLAYBACK_PREFS)).toBe(MANIFEST);
    expect(
      playedSkinFolder(MANIFEST, { ...DEFAULT_PLAYBACK_PREFS, ignoreBeatmapSkin: true }),
    ).toBeNull();
  });

  it('tells when a change needs the playback loaded again', () => {
    for (const key of [
      'ignoreBeatmapHitsounds',
      'ignoreBeatmapColours',
      'ignoreBeatmapSkin',
    ] as const) {
      const on = { ...DEFAULT_PLAYBACK_PREFS, [key]: true };
      expect(overridesChanged(DEFAULT_PLAYBACK_PREFS, on)).toBe(true);
      expect(overridesChanged(on, { ...on })).toBe(false);
    }
    const dimmed: typeof DEFAULT_PLAYBACK_PREFS = { ...DEFAULT_PLAYBACK_PREFS, backgroundDim: 1 };
    expect(overridesChanged(DEFAULT_PLAYBACK_PREFS, dimmed)).toBe(false);
  });
});
