import { describe, expect, it } from 'vitest';
import {
  estimateLoudnessAsync,
  finishMix,
  kWeightingFilters,
  measureLoudness,
  normalizationGain,
  normalizationResult,
  peakLimitedNote,
} from '../src/export/audio/loudness.ts';
import type { Pcm } from '../src/export/audio/mix-types.ts';

const RATE = 48_000;

/** `seconds` of a sine of `frequency` Hz at `dbfs` peak on both channels. */
function sine(seconds: number, dbfs: number, frequency = 997): Float32Array {
  const amplitude = 10 ** (dbfs / 20);
  const out = new Float32Array(Math.round(seconds * RATE));
  for (let i = 0; i < out.length; i++) {
    out[i] = amplitude * Math.sin((2 * Math.PI * frequency * i) / RATE);
  }
  return out;
}

function joined(...parts: Float32Array[]): Float32Array {
  const out = new Float32Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

function stereo(channel: Float32Array): Pcm {
  return { sampleRate: RATE, channels: [channel, channel.slice()] };
}

function scaled(pcm: Pcm, gain: number): Pcm {
  return { ...pcm, channels: pcm.channels.map((c) => c.map((v) => v * gain)) };
}

describe('the K-weighting filter', () => {
  it('has the coefficients of the standard at 48 kHz', () => {
    const [shelf, highPass] = kWeightingFilters(48_000);
    expect(shelf.b0).toBeCloseTo(1.53512485958697, 10);
    expect(shelf.b1).toBeCloseTo(-2.69169618940638, 10);
    expect(shelf.b2).toBeCloseTo(1.19839281085285, 10);
    expect(shelf.a1).toBeCloseTo(-1.69065929318241, 10);
    expect(shelf.a2).toBeCloseTo(0.73248077421585, 10);
    expect(highPass.a1).toBeCloseTo(-1.99004745483398, 10);
    expect(highPass.a2).toBeCloseTo(0.99007225036621, 10);
  });
});

describe('measureLoudness', () => {
  it('reads a 997 Hz sine at -20 dBFS on both channels as -20 LUFS', () => {
    const { integratedLufs, samplePeak } = measureLoudness(stereo(sine(10, -20)));
    expect(Math.abs(integratedLufs - -20)).toBeLessThanOrEqual(0.1);
    expect(samplePeak).toBeCloseTo(0.1, 4);
  });

  it('reads one channel at 0 dBFS as -3.01 LUFS', () => {
    const pcm: Pcm = { sampleRate: RATE, channels: [sine(5, 0), new Float32Array(5 * RATE)] };
    expect(measureLoudness(pcm).integratedLufs).toBeCloseTo(-3.01, 1);
  });

  it('measures at another sample rate as at 48 kHz', () => {
    const rate = 44_100;
    const channel = new Float32Array(10 * rate);
    for (let i = 0; i < channel.length; i++)
      channel[i] = 0.1 * Math.sin((2 * Math.PI * 997 * i) / rate);
    const pcm: Pcm = { sampleRate: rate, channels: [channel, channel] };
    expect(Math.abs(measureLoudness(pcm).integratedLufs - -20)).toBeLessThanOrEqual(0.1);
  });

  it('leaves silence out (absolute gate): a longer silence after the music changes nothing', () => {
    // The blocks across the end of the music count (they are loud enough); the silent ones do not.
    const short = measureLoudness(
      stereo(joined(sine(10, -20), new Float32Array(2 * RATE))),
    ).integratedLufs;
    const long = measureLoudness(
      stereo(joined(sine(10, -20), new Float32Array(60 * RATE))),
    ).integratedLufs;
    expect(long).toBe(short);
    expect(Math.abs(long - -20)).toBeLessThanOrEqual(0.1);
  });

  it('leaves quiet parts more than 10 LU below the rest out (relative gate)', () => {
    // -50 dBFS is above the absolute gate but far below the loud part.
    const result = measureLoudness(stereo(joined(sine(10, -20), sine(30, -50)))).integratedLufs;
    expect(Math.abs(result - -20)).toBeLessThanOrEqual(0.1);
  });

  it('gates out a signal quieter than -70 LUFS on its own (absolute gate)', () => {
    // About -80 LUFS: every block is below the absolute gate, so nothing is left to measure.
    expect(measureLoudness(stereo(sine(10, -80))).integratedLufs).toBe(Number.NEGATIVE_INFINITY);
  });

  it('sets the relative gate from the blocks above the absolute gate only', () => {
    // From the loud blocks alone the gate is about -32.8, which leaves the -34 part out (-20).
    // From every block, the long silence would lower it below -34 and give about -22.8.
    const result = measureLoudness(
      stereo(joined(sine(10, -20), sine(10, -34), new Float32Array(200 * RATE))),
    ).integratedLufs;
    expect(Math.abs(result - -20)).toBeLessThanOrEqual(0.1);
  });

  it('keeps parts within 10 LU in', () => {
    // Half at -20, half at -26: the mean power of the two, not either level.
    const result = measureLoudness(stereo(joined(sine(10, -20), sine(10, -26)))).integratedLufs;
    const expected = 10 * Math.log10((10 ** (-20 / 10) + 10 ** (-26 / 10)) / 2);
    expect(Math.abs(result - expected)).toBeLessThanOrEqual(0.1);
  });

  it('gives -Infinity for silence and for a mix shorter than one block', () => {
    expect(measureLoudness(stereo(new Float32Array(RATE))).integratedLufs).toBe(
      Number.NEGATIVE_INFINITY,
    );
    expect(measureLoudness(stereo(sine(0.3, -20))).integratedLufs).toBe(Number.NEGATIVE_INFINITY);
  });
});

describe('normalizationGain', () => {
  it('brings a quiet mix to the target', () => {
    const pcm = stereo(sine(10, -30));
    const gain = normalizationGain(measureLoudness(pcm), -14);
    expect(gain).toBeCloseTo(10 ** (16 / 20), 2);
    const after = measureLoudness(scaled(pcm, gain));
    expect(Math.abs(after.integratedLufs - -14)).toBeLessThanOrEqual(0.1);
  });

  it('turns a mix louder than the target down', () => {
    const pcm = stereo(sine(10, -6));
    const gain = normalizationGain(measureLoudness(pcm), -14);
    expect(gain).toBeLessThan(1);
    expect(Math.abs(measureLoudness(scaled(pcm, gain)).integratedLufs - -14)).toBeLessThanOrEqual(
      0.1,
    );
  });

  it('stops where the sample peak reaches the ceiling (no limiter)', () => {
    // A quiet sine with one loud click: reaching -14 LUFS would push the click far over 0 dBFS.
    const channel = sine(10, -40);
    channel[RATE] = 0.5;
    const pcm = stereo(channel);
    const measure = measureLoudness(pcm);
    const gain = normalizationGain(measure, -14);
    expect(gain * measure.samplePeak).toBeCloseTo(10 ** (-1 / 20), 6);
    const after = measureLoudness(scaled(pcm, gain));
    expect(after.samplePeak).toBeLessThanOrEqual(10 ** (-1 / 20) + 1e-6);
    expect(after.integratedLufs).toBeLessThan(-14);
    // Another ceiling.
    expect(normalizationGain(measure, -14, -3) * measure.samplePeak).toBeCloseTo(
      10 ** (-3 / 20),
      6,
    );
  });

  it('leaves silence as it is', () => {
    expect(
      normalizationGain({ integratedLufs: Number.NEGATIVE_INFINITY, samplePeak: 0 }, -14),
    ).toBe(1);
  });
});

describe('normalizationResult', () => {
  it('reaches the target when the peak allows', () => {
    const result = normalizationResult({ integratedLufs: -20, samplePeak: 0.1 }, -14);
    expect(result.reachedLufs).toBeCloseTo(-14, 9);
    expect(result.limited).toBe(false);
    expect(result.gain).toBeCloseTo(10 ** (6 / 20), 9);
  });

  it('reports the level reached when the ceiling holds the gain back', () => {
    // Peak 0.8 (-1.94 dBFS) leaves 0.94 dB up to -1 dBFS.
    const result = normalizationResult({ integratedLufs: -17.3, samplePeak: 0.8 }, -14);
    expect(result.limited).toBe(true);
    expect(result.reachedLufs).toBeCloseTo(-17.3 + 20 * Math.log10(10 ** (-1 / 20) / 0.8), 9);
    expect(result.reachedLufs).toBeLessThan(-14);
  });

  it('is not limited for silence or a mix turned down', () => {
    const silent = normalizationResult({ integratedLufs: -Infinity, samplePeak: 0 }, -14);
    expect(silent).toEqual({ gain: 1, reachedLufs: -Infinity, limited: false });
    expect(normalizationResult({ integratedLufs: -8, samplePeak: 1 }, -14).limited).toBe(false);
  });

  it('words the note', () => {
    expect(peakLimitedNote(-16.14, -14)).toBe(
      'Loudness reached -16.1 LUFS, not -14: limited by the -1 dBFS peak ceiling.',
    );
  });

  it('is what finishMix returns', () => {
    const channel = sine(10, -40);
    channel[RATE] = 0.5;
    const pcm = stereo(channel);
    const result = finishMix(pcm, { normalize: true, targetLufs: -14 });
    expect(result?.limited).toBe(true);
    expect(measureLoudness(pcm).integratedLufs).toBeCloseTo(result!.reachedLufs, 1);
    expect(finishMix(stereo(sine(1, -20)), { normalize: false, targetLufs: -14 })).toBeNull();
  });
});

describe('finishMix', () => {
  const stereo = (dbfs: number): Pcm => {
    const tone = sine(5, dbfs);
    return { sampleRate: RATE, channels: [Float32Array.from(tone), Float32Array.from(tone)] };
  };

  it('scales the mix to the master’s target loudness when it normalises', () => {
    for (const targetLufs of [-16, -14, -23]) {
      const pcm = stereo(-20);
      finishMix(pcm, { normalize: true, targetLufs });
      expect(measureLoudness(pcm).integratedLufs, String(targetLufs)).toBeCloseTo(targetLufs, 1);
    }
  });

  it('leaves the mix as it is when the master does not normalise', () => {
    const pcm = stereo(-20);
    const before = Float32Array.from(pcm.channels[0]!);
    finishMix(pcm, { normalize: false, targetLufs: -14 });
    // Compared without printing the arrays: a difference would make a huge report.
    expect(pcm.channels[0]!.every((value, i) => value === before[i])).toBe(true);
  });

  it('lowers the gain instead of letting a peak pass -1 dBFS', () => {
    const pcm = stereo(-3);
    finishMix(pcm, { normalize: true, targetLufs: -9 });
    expect(measureLoudness(pcm).samplePeak).toBeLessThanOrEqual(10 ** (-1 / 20) + 1e-6);
  });
});

/** The guess made of a song, with nothing to wait for. */
const guess = (song: Pcm) => estimateLoudnessAsync(song, async () => {});

describe('estimateLoudnessAsync', () => {
  it('reads a song as its first two minutes are', async () => {
    // 2 minutes at -30 dBFS, then 30 s at -10 dBFS: only the first part is listened to.
    const song = stereo(joined(sine(120, -30), sine(30, -10)));
    const estimate = await guess(song);
    const first = measureLoudness(stereo(sine(120, -30)));
    expect(estimate.integratedLufs).toBeCloseTo(first.integratedLufs, 6);
    expect(estimate.samplePeak).toBeCloseTo(first.samplePeak, 6);
    expect(estimate.integratedLufs).toBeLessThan(measureLoudness(song).integratedLufs - 1);
  });

  it('reads a short song whole', async () => {
    const song = stereo(sine(10, -20));
    expect(await guess(song)).toEqual(measureLoudness(song));
  });

  it('is worked out in slices of work time, to the same measure, not with a pause after every step', async () => {
    const song = stereo(joined(sine(60, -25), sine(100, -12)));
    // A clock that says a millisecond passed for every time it is looked at: the work is the steps.
    let clock = 0;
    let pauses = 0;
    const sliced = await estimateLoudnessAsync(
      song,
      async () => {
        pauses++;
      },
      () => clock++,
    );
    // The first two minutes, measured in one go.
    const frames = 120 * RATE;
    const whole = measureLoudness({
      sampleRate: RATE,
      channels: song.channels.map((channel) => channel.subarray(0, frames)),
    });
    expect(sliced).toEqual(whole);
    // About 120 steps and a pause every 8 ms of them: a dozen or so, not one per step.
    expect(pauses).toBeGreaterThan(5);
    expect(pauses).toBeLessThan(30);
  });

  it('does not pause at all for work that takes less than a slice', async () => {
    let pauses = 0;
    await estimateLoudnessAsync(
      stereo(sine(10, -20)),
      async () => {
        pauses++;
      },
      () => 0,
    );
    expect(pauses).toBe(0);
  });

  it('reads a silent song as silence', async () => {
    const silent = stereo(new Float32Array(RATE * 5));
    const sliced = await guess(silent);
    expect(sliced.integratedLufs).toBe(Number.NEGATIVE_INFINITY);
    expect(sliced).toEqual(measureLoudness(silent));
  });
});
