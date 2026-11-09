/**
 * An export of the whole video takes the loudness the preview measured of its mix instead of
 * measuring it again, when the mix is the same (the key of its plan says so); a range is
 * measured on its own.
 */
import { describe, expect, it } from 'vitest';
import { finishMix, measureLoudness } from '../src/export/audio/loudness.ts';
import { mixKey } from '../src/export/audio/mix-key.ts';
import type { MixPlan, Pcm } from '../src/export/audio/mix-types.ts';
import { reusableLoudness } from '../src/export/export-audio.ts';

const RATE = 48_000;

function sine(seconds: number, amplitude: number): Pcm {
  const channel = new Float32Array(Math.round(seconds * RATE));
  for (let i = 0; i < channel.length; i++) {
    channel[i] = amplitude * Math.sin((2 * Math.PI * 997 * i) / RATE);
  }
  return { sampleRate: RATE, channels: [channel, channel.slice()] };
}

const plan = {
  durationMs: 5000,
  music: [],
  sounds: [],
  master: [],
  whooshes: [],
  media: [],
} as unknown as MixPlan;

describe('finishing a mix with a loudness that is known', () => {
  const master = { normalize: true, targetLufs: -14 };

  it('gives the same mix as measuring it when the known measure is the mix’s own', () => {
    const measured = sine(6, 0.05);
    const reused = sine(6, 0.05);
    finishMix(measured, master);
    finishMix(reused, master, measureLoudness(reused));
    expect(reused.channels[0]).toEqual(measured.channels[0]);
    expect(reused.channels[1]).toEqual(measured.channels[1]);
  });

  it('uses the known measure, not the mix: the gain follows it', () => {
    const mix = sine(6, 0.05);
    const real = measureLoudness(mix);
    // Claimed to be 6 dB louder than it is: the gain is 6 dB less.
    const claimed = { ...real, integratedLufs: real.integratedLufs + 6 };
    const reference = sine(6, 0.05);
    finishMix(reference, master);
    finishMix(mix, master, claimed);
    const ratio = mix.channels[0]![1000]! / reference.channels[0]![1000]!;
    expect(20 * Math.log10(ratio)).toBeCloseTo(-6, 1);
  });

  it('leaves a mix that is not normalised alone', () => {
    const mix = sine(2, 0.1);
    const before = mix.channels[0]!.slice();
    finishMix(mix, { normalize: false, targetLufs: -14 }, { integratedLufs: -40, samplePeak: 0.1 });
    expect(mix.channels[0]).toEqual(before);
  });
});

describe('the loudness an export may reuse', () => {
  it('is the preview’s measure when the whole video is exported and the mix has the same key', async () => {
    const key = await mixKey(plan);
    const job = { output: { range: null }, loudness: { key, lufs: -17.5, peak: 0.8 } };
    expect(await reusableLoudness(job, plan)).toEqual({ integratedLufs: -17.5, samplePeak: 0.8 });
    const silent = { output: { range: null }, loudness: { key, lufs: null, peak: 0 } };
    expect((await reusableLoudness(silent, plan))!.integratedLufs).toBe(Number.NEGATIVE_INFINITY);
  });

  it('is nothing for a range, which is measured on its own', async () => {
    const key = await mixKey(plan);
    const job = {
      output: { range: { start: 1000, end: 3000, fadeMs: 0 } },
      loudness: { key, lufs: -17.5, peak: 0.8 },
    };
    expect(await reusableLoudness(job, plan)).toBeNull();
  });

  it('is nothing when the mix is another one, or the job carries no measure', async () => {
    const key = await mixKey(plan);
    const other = { ...plan, durationMs: 5001 } as MixPlan;
    const job = { output: { range: null }, loudness: { key, lufs: -17.5, peak: 0.8 } };
    expect(await reusableLoudness(job, other)).toBeNull();
    expect(await reusableLoudness({ output: { range: null } }, plan)).toBeNull();
    expect(await reusableLoudness({ output: { range: null }, loudness: null }, plan)).toBeNull();
  });
});
