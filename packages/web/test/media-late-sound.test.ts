/**
 * A media file with sound only, whose sound starts after the file's time 0: the mix plays it to
 * its end, where the time line and the waveform say it ends, and loops it over the same length.
 */
import type { AssetRef } from '@ord/core';
import { PerPlay } from '@ord/core/edit';
import type { AudioSchedule } from '@ord/core/edit';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mixMediaOf } from '../src/export/audio/media-sources.ts';
import { planMix } from '../src/export/audio/mix-plan.ts';
import type { MixSources } from '../src/export/audio/mix-plan.ts';
import { mix } from '../src/export/audio/mixer.ts';
import type { SparsePcm } from '../src/render/media/sparse-pcm.ts';
import { openTrack } from '../src/studio/timeline/wave/container-peaks.ts';
import { newTimeline } from './project-fixtures.ts';

const RATE = 48_000;
/** The sound: 2 s of a steady level, from 5 s on the file's clock. */
const START_US = 5_000_000;
const FRAMES = 2 * RATE;
const LEVEL = 0.5;

const track = vi.hoisted(() => ({ startUs: 0 }));

vi.mock('../src/render/media/media-file.ts', () => ({
  MediaFile: {
    open: async () => ({
      header: {
        video: null,
        sounds: [
          {
            sampleRate: 48_000,
            channels: 1,
            outputFrames: 2 * 48_000,
            primingFrames: 0,
            startUs: track.startUs,
          },
        ],
      },
      close: () => {},
    }),
  },
}));
vi.mock('../src/render/media/sound-windows.ts', async (original) => ({
  ...(await original<typeof import('../src/render/media/sound-windows.ts')>()),
  soundProblem: async () => null,
}));

const FILE: AssetRef = { sha256: 'a'.repeat(64), type: 'm4a', name: 'voice.m4a' };

afterEach(() => {
  track.startUs = 0;
});

/** The file opened for the mix, as a time line with one sound clip of it has it. */
async function opened() {
  const timeline = newTimeline();
  timeline.audio = [
    {
      id: 't',
      muted: false,
      clips: [
        {
          id: 'c',
          kind: 'media',
          stream: 0,
          disabled: false,
          source: { kind: 'asset', asset: FILE },
        },
      ],
    },
  ] as never;
  return mixMediaOf({ timeline }, new Set());
}

function sources(files: MixSources['files'], duration: number, loop: boolean): MixSources {
  const schedule: AudioSchedule = {
    durationMs: duration,
    gameplay: [],
    oneShots: [],
    songs: [],
    media: [
      {
        clipId: 'c',
        track: 't',
        asset: FILE,
        at: 0,
        duration,
        inPoint: 0,
        streams: [0],
        loop,
        speed: 1,
        keepPitch: true,
        level: { constant: 1, curves: [] },
      },
    ],
  };
  return {
    schedule,
    plays: new PerPlay({
      sounds: [],
      loops: [],
      samplesOf: () => [],
      speed: { rate: 1, pitch: 1 },
      failSound: 'fail',
      storyboardSample: (name) => name,
      skinOnly: { samplesOf: () => [], failSound: 'fail' },
    }),
    files,
  };
}

/** The mix of the clip, `duration` ms long, with the file's windows filled with its sound. */
async function mixed(duration: number, loop: boolean): Promise<Float32Array> {
  const media = await opened();
  const plan = planMix(sources(media.files, duration, loop));
  const sound = [...media.sounds.values()][0] as SparsePcm;
  const first = Math.round((START_US * RATE) / 1e6);
  const samples = new Float32Array(sound.frames);
  samples.fill(LEVEL, first, first + FRAMES);
  sound.set(0, [samples]);
  const out = await mix(plan, { music: null, samples: new Map(media.sounds) });
  return out.channels[0] as Float32Array;
}

/** The loudest sample of `channel` between `from` and `to`, seconds. */
function peak(channel: Float32Array, from: number, to: number): number {
  let loudest = 0;
  for (let i = Math.round(from * RATE); i < Math.round(to * RATE); i++) {
    loudest = Math.max(loudest, Math.abs(channel[i] ?? 0));
  }
  return loudest;
}

describe('a sound alone that starts after the file does', () => {
  it('lasts until its last sample, as long as its waveform', async () => {
    track.startUs = START_US;
    expect((await opened()).files.get(FILE.sha256)?.durationMs).toBe(7000);
    track.startUs = 0;
    expect((await opened()).files.get(FILE.sha256)?.durationMs).toBe(2000);
  });

  it('has a waveform as long as the mix plays it', async () => {
    track.startUs = START_US;
    const wave = await openTrack(FILE.sha256, 0);
    const mixedMs = (await opened()).files.get(FILE.sha256)?.durationMs;
    wave?.close();
    expect(mixedMs).toBe(7000);
    expect(wave?.durationMs).toBe(mixedMs);
  });

  it('is mixed where it sounds, not cut at the length of its sound', async () => {
    track.startUs = START_US;
    const channel = await mixed(7000, false);
    expect(peak(channel, 0, 4.9)).toBe(0);
    expect(peak(channel, 5.1, 6.9)).toBeGreaterThan(LEVEL / 4);
  });

  it('loops over the whole file, its silence before the sound included', async () => {
    track.startUs = START_US;
    const channel = await mixed(14_000, true);
    expect(peak(channel, 7.1, 11.9)).toBe(0);
    expect(peak(channel, 12.1, 13.9)).toBeGreaterThan(LEVEL / 4);
  });
});
