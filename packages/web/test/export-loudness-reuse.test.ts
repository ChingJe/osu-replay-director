/**
 * An export of the whole video takes the loudness the preview measured of its mix instead of
 * measuring it again, when the mix is the same (the key of its plan says so); a range is
 * measured on its own.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { finishMix, measureLoudness } from '../src/export/audio/loudness.ts';
import { mixKey, mixSources } from '../src/export/audio/mix-key.ts';
import type { MixPlan, Pcm } from '../src/export/audio/mix-types.ts';
import { reusableLoudness } from '../src/export/export-audio.ts';

const RATE = 48_000;

/** What the files under the URLs hold now. */
const stored = vi.hoisted(() => ({ files: new Map<string, string>() }));
vi.mock('../src/fetch.ts', () => ({
  fetchBytes: async (url: string): Promise<ArrayBuffer> => {
    const text = stored.files.get(url);
    if (text === undefined) throw new Error('no such file');
    return new TextEncoder().encode(text).buffer as ArrayBuffer;
  },
}));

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

beforeEach(() => {
  stored.files.clear();
});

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
    expect(await reusableLoudness(job, plan, null)).toEqual({
      integratedLufs: -17.5,
      samplePeak: 0.8,
    });
    const silent = { output: { range: null }, loudness: { key, lufs: null, peak: 0 } };
    expect((await reusableLoudness(silent, plan, null))!.integratedLufs).toBe(
      Number.NEGATIVE_INFINITY,
    );
  });

  it('is nothing for a range, which is measured on its own', async () => {
    const key = await mixKey(plan);
    const job = {
      output: { range: { start: 1000, end: 3000, fadeMs: 0 } },
      loudness: { key, lufs: -17.5, peak: 0.8 },
    };
    expect(await reusableLoudness(job, plan, null)).toBeNull();
  });

  it('is nothing when the mix is another one, or the job carries no measure', async () => {
    const key = await mixKey(plan);
    const other = { ...plan, durationMs: 5001 } as MixPlan;
    const job = { output: { range: null }, loudness: { key, lufs: -17.5, peak: 0.8 } };
    expect(await reusableLoudness(job, other, null)).toBeNull();
    expect(await reusableLoudness({ output: { range: null } }, plan, null)).toBeNull();
    expect(
      await reusableLoudness({ output: { range: null }, loudness: null }, plan, null),
    ).toBeNull();
  });

  it('is nothing when a file the mix plays from changed under the same URL', async () => {
    const withSample = {
      ...plan,
      sounds: [{ at: 0, sample: 'ord://skin/hit.wav', level: { base: 1, curves: [] } }],
    } as unknown as MixPlan;
    stored.files.set('ord://song', 'music');
    stored.files.set('ord://skin/hit.wav', 'click');
    const key = await mixKey(withSample, await mixSources(withSample, 'ord://song'));
    const job = { output: { range: null }, loudness: { key, lufs: -17.5, peak: 0.8 } };
    expect(await reusableLoudness(job, withSample, 'ord://song')).toEqual({
      integratedLufs: -17.5,
      samplePeak: 0.8,
    });
    stored.files.set('ord://skin/hit.wav', 'a louder click');
    expect(await reusableLoudness(job, withSample, 'ord://song')).toBeNull();
    stored.files.set('ord://skin/hit.wav', 'click');
    stored.files.set('ord://song', 'other music');
    expect(await reusableLoudness(job, withSample, 'ord://song')).toBeNull();
  });

  it('is nothing, not a failure, when the key cannot be worked out', async () => {
    const withSample = {
      ...plan,
      sounds: [{ at: 0, sample: 'ord://skin/hit.wav', level: { base: 1, curves: [] } }],
    } as unknown as MixPlan;
    stored.files.set('ord://skin/hit.wav', 'click');
    const key = await mixKey(withSample, await mixSources(withSample, null));
    const job = { output: { range: null }, loudness: { key, lufs: -17.5, peak: 0.8 } };
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(crypto.subtle, 'digest').mockRejectedValue(new Error('no digest'));
    // The digest of the plan fails too: the export measures its own mix.
    await expect(reusableLoudness(job, withSample, null)).resolves.toBeNull();
    expect(warn).toHaveBeenCalled();
    vi.restoreAllMocks();
  });
});
