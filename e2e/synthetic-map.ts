// A short synthetic beatmap for the playback tests: three circles, a slider
// with one tick, a break and a spinner, with a generated click track as its
// audio.
// Everything is made at test time; nothing here is a third-party asset.

import { osuFile } from '../test-support/osu-file.ts';
import { wavFile } from '../test-support/wav.ts';

/** Beat length of the map (120 BPM), in ms. */
const BEAT = 500;

/**
 * The map's maximum combo, counted by hand from the objects below (not by
 * the engine): 3 circles, the slider's head, tick and tail, and the spinner.
 */
export const SYNTHETIC_MAX_COMBO = 3 + 3 + 1;
/** Circles, the slider and the spinner. */
export const SYNTHETIC_OBJECT_COUNT = 5;

/** When the objects are, for screenshots. */
export const SYNTHETIC_TIMES = {
  circles: 1500,
  /** The slider runs from 2500 to 3500 ms; its tick is at 3000. */
  sliderMiddle: 3050,
  /** The spinner runs from 4500 to 6500 ms. */
  spinnerMiddle: 5600,
} as const;

/**
 * `hp`: the HP drain rate (4 by default; 10 fails a play that misses a few circles); `ids`: the
 * `BeatmapID` and `BeatmapSetID` the file gives (none by default, as a map never submitted).
 */
export function syntheticOsuFile(
  audio: string,
  version = 'Auto Test',
  hp = 4,
  ids: { BeatmapID: number; BeatmapSetID: number } | null = null,
): string {
  return osuFile({
    general: { AudioFilename: audio, AudioLeadIn: 0, Mode: 0, StackLeniency: undefined },
    metadata: {
      Title: 'Synthetic Song',
      Artist: 'Synthetic Artist',
      Creator: 'Test Mapper',
      Version: version,
      ...ids,
    },
    // 140 osu! pixels per beat: the 280-pixel slider lasts two beats.
    difficulty: { HPDrainRate: hp, CircleSize: 4, OverallDifficulty: 6, ApproachRate: 8 },
    // A break between the slider and the spinner, marked on the timeline.
    events: ['2,3600,4400'],
    timingPoints: [`0,${BEAT},4,1,0,70,1,0`],
    hitObjects: [
      '100,100,1000,5,0,0:0:0:0:',
      '220,140,1500,1,2,0:0:0:0:',
      '340,100,2000,1,0,0:0:0:0:',
      '100,260,2500,2,0,L|380:260,1,280',
      '256,192,4500,12,0,6500,0:0:0:0:',
    ],
  });
}

/**
 * A WAV of `durationMs` with a short 880 Hz click on every beat, so that the
 * music can be heard against the hit sounds.
 */
export function clickTrackWav(durationMs: number): Buffer {
  return wavFile(durationMs, { sampleRate: 22050, clicks: { everyMs: BEAT } });
}
