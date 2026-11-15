import { describe, expect, it, vi } from 'vitest';
import type { Level } from '@ord/core/edit';
import { finishMix, measureLoudness } from '../src/export/audio/loudness.ts';
import { mixFinished } from '../src/export/audio/mix-finish.ts';
import type { MixPlan, Pcm } from '../src/export/audio/mix-types.ts';
import { mix } from '../src/export/audio/mixer.ts';
import type { MixAssets } from '../src/export/audio/mixer.ts';

const OUT = 48_000;
const LEVEL: Level = { constant: 1, curves: [] };

function sine(seconds: number, frequency: number, amplitude: number): Pcm {
  const data = new Float32Array(Math.round(seconds * OUT));
  for (let i = 0; i < data.length; i++) {
    data[i] = amplitude * Math.sin((2 * Math.PI * frequency * i) / OUT);
  }
  return { sampleRate: OUT, channels: [data, data.slice()] };
}

function click(): Pcm {
  const data = new Float32Array(2400);
  for (let i = 0; i < data.length; i++) data[i] = Math.exp(-i / 240) * Math.sin(i * 0.3);
  return { sampleRate: OUT, channels: [data] };
}

/** A mix of 5.3 s: a song and a hit sound every 100 ms. */
function plan(amplitude = 1): { plan: MixPlan; assets: MixAssets } {
  return {
    plan: {
      durationMs: 5300,
      music: [
        {
          at: 0,
          duration: 5300,
          from: 0,
          speed: { rate: 1, pitch: 1 },
          level: { constant: amplitude, curves: [] },
        },
      ],
      sounds: Array.from({ length: 50 }, (_, i) => ({ at: i * 100, sample: 'hit', level: LEVEL })),
      master: [],
      media: [],
    } as unknown as MixPlan,
    assets: { music: sine(8, 330, 0.3), samples: new Map([['hit', click()]]) },
  };
}

/** What the export hands the encoder, joined. */
async function finished(
  mixed: { plan: MixPlan; assets: MixAssets },
  master: { normalize: boolean; targetLufs: number },
  known: Parameters<typeof mixFinished>[3] = null,
) {
  const left: number[] = [];
  const right: number[] = [];
  const events: string[] = [];
  const progress: number[] = [];
  let passes = 0;
  const counting: MixAssets = {
    ...mixed.assets,
    prepare: async (from) => {
      if (from === 0) passes++;
    },
  };
  await mixFinished(
    mixed.plan,
    counting,
    master,
    known,
    (block) => {
      left.push(...block.channels[0]!);
      right.push(...block.channels[1]!);
    },
    {
      onProgress: (fraction) => progress.push(fraction),
      onPeakLimited: (limited) => events.push(JSON.stringify(limited)),
    },
  );
  return {
    left: Float32Array.from(left),
    right: Float32Array.from(right),
    passes,
    progress,
    events,
  };
}

/** Whether the two have the same bits (a failing `toEqual` of a whole mix would take minutes to print). */
function sameBits(a: Float32Array, b: Float32Array | undefined): boolean {
  if (b === undefined || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (!Object.is(a[i], b[i])) return false;
  return true;
}

describe('mixFinished', () => {
  const master = { normalize: true, targetLufs: -14 };

  it('gives the samples of the whole mix finished at once, in two passes', async () => {
    const mixed = plan(0.2);
    const whole = await mix(mixed.plan, mixed.assets);
    const result = finishMix(whole, master);
    const out = await finished(mixed, master);
    expect(out.passes).toBe(2);
    expect(sameBits(out.left, whole.channels[0])).toBe(true);
    expect(sameBits(out.right, whole.channels[1])).toBe(true);
    // The gain did something: the mix is not as it was mixed.
    expect(result?.gain).not.toBe(1);
  });

  it('mixes once and applies the gain of a loudness that is known', async () => {
    const mixed = plan(0.2);
    const whole = await mix(mixed.plan, mixed.assets);
    const known = measureLoudness(whole);
    finishMix(whole, master, known);
    const out = await finished(mixed, master, known);
    expect(out.passes).toBe(1);
    expect(sameBits(out.left, whole.channels[0])).toBe(true);
    // A measure that is not the mix's own sets the gain: the gain follows it, as it does in finishMix.
    const claimed = { ...known, integratedLufs: known.integratedLufs + 6 };
    const other = await mix(mixed.plan, mixed.assets);
    finishMix(other, master, claimed);
    expect(sameBits((await finished(mixed, master, claimed)).right, other.channels[1])).toBe(true);
  });

  it('hands the mix over as it is when the bus does not normalise, in one pass', async () => {
    const mixed = plan(0.2);
    const whole = await mix(mixed.plan, mixed.assets);
    const out = await finished(mixed, { normalize: false, targetLufs: -14 });
    expect(out.passes).toBe(1);
    expect(sameBits(out.left, whole.channels[0])).toBe(true);
  });

  it('applies the gain once: 6 dB up doubles the samples', async () => {
    const mixed = plan(0.1);
    mixed.plan = { ...mixed.plan, sounds: [] };
    const whole = await mix(mixed.plan, mixed.assets);
    const target = measureLoudness(whole).integratedLufs + 20 * Math.log10(2);
    const out = await finished(mixed, { normalize: true, targetLufs: target });
    for (let i = 0; i < out.left.length; i += 97) {
      expect(out.left[i]).toBeCloseTo(2 * whole.channels[0]![i]!, 6);
    }
  });

  it('says when the peak ceiling held the level back, as the finished mix says it', async () => {
    // A mix with a low level and a high peak: the click is far above the song's loudness.
    const mixed = plan(0.01);
    mixed.assets = {
      ...mixed.assets,
      samples: new Map([['hit', { sampleRate: OUT, channels: [new Float32Array(300).fill(1)] }]]),
    };
    const whole = await mix(mixed.plan, mixed.assets);
    const result = finishMix(whole, master);
    expect(result?.limited).toBe(true);
    const out = await finished(mixed, master);
    expect(out.events).toEqual([
      JSON.stringify({ reachedLufs: result!.reachedLufs, targetLufs: master.targetLufs }),
    ]);
    expect(sameBits(out.left, whole.channels[0])).toBe(true);
  });

  it('reports half of the progress for each of the two passes, and all of it for one', async () => {
    const mixed = plan(0.2);
    const two = await finished(mixed, master);
    expect(two.progress).toHaveLength(12);
    expect(two.progress.at(-1)).toBe(1);
    expect(two.progress[5]).toBeCloseTo(0.5, 10);
    expect(two.progress.every((value, i) => i === 0 || value > two.progress[i - 1]!)).toBe(true);
    const one = await finished(mixed, { normalize: false, targetLufs: -14 });
    expect(one.progress).toHaveLength(6);
    expect(one.progress.at(-1)).toBe(1);
  });

  it('measures silence without a gain', async () => {
    const mixed = plan(0);
    mixed.plan = { ...mixed.plan, sounds: [] };
    const out = await finished(mixed, master);
    expect(out.left.every((value) => value === 0)).toBe(true);
    expect(out.passes).toBe(2);
  });

  it('can be aborted during the measuring pass', async () => {
    const mixed = plan(0.2);
    const controller = new AbortController();
    const reason = new Error('stop');
    await expect(
      mixFinished(mixed.plan, mixed.assets, master, null, () => {}, {
        signal: controller.signal,
        onProgress: () => controller.abort(reason),
      }),
    ).rejects.toBe(reason);
  });
});

describe('mixFinished over a long mix', () => {
  it('holds no more than a block at a time, however long the mix is', async () => {
    // An hour of a sample that loops: a whole mix of it is 1.4 GB of float PCM.
    const hour = 3600 * 1000;
    const mixed = plan(0.2);
    mixed.plan = {
      ...mixed.plan,
      durationMs: hour,
      music: [],
      sounds: [
        {
          at: 0,
          sample: 'loop',
          level: LEVEL,
          loopUntil: hour,
          rate: 1,
        },
      ],
    } as unknown as MixPlan;
    mixed.assets = {
      music: null,
      samples: new Map([['loop', sine(0.5, 220, 0.1)]]),
    };
    const created: number[] = [];
    const RealFloat32Array = Float32Array;
    class Spy extends RealFloat32Array {
      constructor(...args: unknown[]) {
        super(...(args as [number]));
        created.push(this.length);
      }
    }
    vi.stubGlobal('Float32Array', Spy);
    const sizes: number[] = [];
    try {
      await mixFinished(
        mixed.plan,
        mixed.assets,
        { normalize: true, targetLufs: -14 },
        null,
        (block) => {
          sizes.push(block.channels[0]!.length);
        },
      );
    } finally {
      vi.unstubAllGlobals();
    }
    // Both passes: 3,600 blocks each, none over a second.
    expect(sizes).toHaveLength(3600);
    expect(Math.max(...sizes)).toBeLessThanOrEqual(OUT);
    // Nothing the length of the mix (or of many blocks) was ever made.
    expect(Math.max(...created)).toBeLessThanOrEqual(2 * OUT);
  }, 120_000);
});
