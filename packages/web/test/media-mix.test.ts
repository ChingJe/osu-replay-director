/**
 * The sound of media files in the mix when it is read a window at a time (`SparsePcm`): every
 * frame the mixer reads from the windows is the frame it reads from the whole track, resampled
 * or not, mixed down from many channels or not, across the edge of a window, looping; a window
 * that is not held is silent; and the mixer fills the windows it reads before each block.
 */
import { describe, expect, it } from 'vitest';
import type { MediaCue, MixPlan, MixSound, Pcm } from '../src/export/audio/mix-types.ts';
import { neededWindows } from '../src/export/audio/media-sources.ts';
import { mix } from '../src/export/audio/mixer.ts';
import { SparsePcm, WINDOW_FRAMES } from '../src/render/media/sparse-pcm.ts';

const OUT = 48_000;

/** A noisy, varied signal (a deterministic pseudo-random walk), `frames` long. */
function signal(frames: number, seed: number): Float32Array {
  const data = new Float32Array(frames);
  let state = seed;
  let level = 0;
  for (let i = 0; i < frames; i++) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    level = level * 0.95 + ((state / 4294967296) * 2 - 1) * 0.1;
    data[i] = level;
  }
  return data;
}

/** The same sound as windows of a sparse sound; `only` holds only those windows. */
function sparse(pcm: Pcm, only?: readonly number[]): SparsePcm {
  const frames = pcm.channels[0]!.length;
  const sound = new SparsePcm(pcm.sampleRate, frames, pcm.channels.length);
  for (let w = 0; w * WINDOW_FRAMES < frames; w++) {
    if (only && !only.includes(w)) continue;
    sound.set(
      w,
      pcm.channels.map((channel) => channel.slice(w * WINDOW_FRAMES, (w + 1) * WINDOW_FRAMES)),
    );
  }
  return sound;
}

function plan(cue: Partial<MediaCue>, durationMs: number): MixPlan {
  return {
    durationMs,
    music: [],
    sounds: [],
    master: [],
    media: [
      {
        at: 0,
        duration: durationMs,
        sample: 'file',
        from: 0,
        speed: 1,
        keepPitch: true,
        level: { constant: 1, curves: [] },
        ...cue,
      },
    ],
  };
}

async function mixed(sound: MixSound, p: MixPlan): Promise<Float32Array[]> {
  return (await mix(p, { music: null, samples: new Map([['file', sound]]) }))
    .channels as Float32Array[];
}

describe('the sound of a media file read by windows', () => {
  // A sound a little longer than a window, so that a cue plays across the edge of the first.
  const frames = WINDOW_FRAMES + 20_000;

  it('is mixed exactly as the whole sound is, at the output rate', async () => {
    const pcm: Pcm = { sampleRate: OUT, channels: [signal(frames, 1), signal(frames, 2)] };
    // From 10.5 s: the cue crosses the window's edge (at 10.92 s).
    const p = plan({ from: 10_500, duration: 800 }, 900);
    expect(await mixed(sparse(pcm), p)).toEqual(await mixed(pcm, p));
  });

  it('is mixed exactly as the whole sound is, resampled from 44.1 kHz', async () => {
    const rate = 44_100;
    const length = Math.round(WINDOW_FRAMES * 1.04);
    const pcm: Pcm = { sampleRate: rate, channels: [signal(length, 3)] };
    // The edge of the window is at 11.88 s of this sound.
    const p = plan({ from: 11_500, duration: 800 }, 900);
    expect(await mixed(sparse(pcm), p)).toEqual(await mixed(pcm, p));
  });

  it('is mixed exactly as the whole sound is when it loops back to its start', async () => {
    const pcm: Pcm = { sampleRate: OUT, channels: [signal(frames, 4)] };
    const duration = Math.round((frames * 1000) / OUT);
    const p = plan({ from: duration - 200, duration: 600, period: duration }, 700);
    expect(await mixed(sparse(pcm), p)).toEqual(await mixed(pcm, p));
  });

  it('mixes 5.1 sound down to a pair as the whole sound is', async () => {
    const pcm: Pcm = {
      sampleRate: OUT,
      channels: Array.from({ length: 6 }, (_, c) => signal(30_000, 10 + c)),
    };
    const p = plan({ from: 0, duration: 500 }, 500);
    const [left, right] = await mixed(pcm, p);
    expect(await mixed(sparse(pcm), p)).toEqual([left, right]);
    // The centre and the back pair are in it, the low-frequency channel is not.
    const [fl, fr, centre, , bl, br] = pcm.channels as [Float32Array, ...Float32Array[]];
    for (const i of [100, 5000, 20_000]) {
      expect(left![i]).toBeCloseTo(fl[i]! + Math.SQRT1_2 * (centre![i]! + bl![i]!), 5);
      expect(right![i]).toBeCloseTo(fr![i]! + Math.SQRT1_2 * (centre![i]! + br![i]!), 5);
    }
  });

  it('is silent where a window is not held, and sounds again where one is', async () => {
    const pcm: Pcm = { sampleRate: OUT, channels: [signal(frames, 5)] };
    const p = plan({ from: 10_000, duration: 2000 }, 2000);
    const [heard] = await mixed(sparse(pcm, [1]), p);
    const [whole] = await mixed(pcm, p);
    const edge = WINDOW_FRAMES - 10_000 * 48;
    expect([...heard!.subarray(0, edge - 4)].every((value) => value === 0)).toBe(true);
    expect([...heard!.subarray(edge + 4)]).toEqual([...whole!.subarray(edge + 4)]);
  });

  it('is filled for each block of the mix before the block is rendered', async () => {
    const pcm: Pcm = { sampleRate: OUT, channels: [signal(10_000, 6)] };
    const sound = new SparsePcm(OUT, 10_000, 1);
    const asked: [number, number][] = [];
    const result = await mix(plan({}, 2500), {
      music: null,
      samples: new Map([['file', sound]]),
      prepare: async (from, to) => {
        asked.push([from, to]);
        if (!sound.has(0)) sound.set(0, pcm.channels);
      },
    });
    expect(asked).toEqual([
      [0, 1000],
      [1000, 2000],
      [2000, 3000],
    ]);
    expect([...result.channels[0]!.subarray(0, 10_000)]).toEqual([...pcm.channels[0]!]);
  });
});

/**
 * The mix of `pcm` read as the export reads it: before each block of the mix the windows
 * `neededWindows` names for it are held, and every other window is let go of. Whatever the mixer
 * reads beyond them would be silence, so this equals the mix of the whole sound only if they are enough.
 */
async function mixedByNeeds(pcm: Pcm, p: MixPlan): Promise<Float32Array[]> {
  const frames = pcm.channels[0]!.length;
  const sound = new SparsePcm(pcm.sampleRate, frames, pcm.channels.length);
  return (
    await mix(p, {
      music: null,
      samples: new Map([['file', sound]]),
      prepare: async (from, to) => {
        const needed = neededWindows(p, 'file', sound, from, to);
        for (const w of sound.held()) if (!needed.has(w)) sound.delete(w);
        for (const w of needed) {
          if (sound.has(w)) continue;
          sound.set(
            w,
            pcm.channels.map((channel) =>
              channel.slice(w * WINDOW_FRAMES, (w + 1) * WINDOW_FRAMES),
            ),
          );
        }
      },
    })
  ).channels as Float32Array[];
}

describe('the windows the plan asks for', () => {
  // A cue is cut into the windows it reads, at the rate of the sound, with the frames the
  // resampler reads either side of a position: each case puts the cue at an edge of a window.
  const cases: { name: string; rate: number; from: number; duration: number; period?: boolean }[] =
    [
      { name: 'ends just before the edge of a window', rate: 48_000, from: 10_000, duration: 922 },
      { name: 'ends just after the edge of a window', rate: 48_000, from: 10_000, duration: 923 },
      { name: 'starts just after the edge of a window', rate: 48_000, from: 10_923, duration: 700 },
      {
        name: 'ends exactly on the edge of a window (8 kHz)',
        rate: 8000,
        from: 65_000,
        duration: 536,
      },
      {
        name: 'starts exactly on the edge of a window (8 kHz)',
        rate: 8000,
        from: 65_536,
        duration: 400,
      },
      {
        name: 'is resampled from 44.1 kHz across an edge',
        rate: 44_100,
        from: 11_500,
        duration: 800,
      },
      { name: 'is resampled from 96 kHz across an edge', rate: 96_000, from: 5000, duration: 900 },
      {
        name: 'begins at a fraction of a millisecond',
        rate: 48_000,
        from: 10_922.37,
        duration: 600,
      },
      {
        name: 'loops back to the start of the sound',
        rate: 48_000,
        from: 24_300,
        duration: 1500,
        period: true,
      },
    ];
  for (const item of cases) {
    it(`give the mixer what it reads when a cue ${item.name}`, async () => {
      // Two windows and a little: the sound is longer than the cue reads.
      const frames = Math.round(item.rate * (item.rate === 8000 ? 75 : 25));
      const pcm: Pcm = {
        sampleRate: item.rate,
        channels: [signal(frames, 20), signal(frames, 21)],
      };
      const duration = (frames * 1000) / item.rate;
      const p = plan(
        {
          from: item.from,
          duration: item.duration,
          ...(item.period === true ? { period: duration } : {}),
        },
        item.duration + 50,
      );
      expect(await mixedByNeeds(pcm, p)).toEqual(await mixed(pcm, p));
    });
  }
});
