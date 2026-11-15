import { describe, expect, it } from 'vitest';
import { LoudnessMeter, measureLoudness } from '../src/export/audio/loudness.ts';
import type { LoudnessMeasurement } from '../src/export/audio/loudness.ts';
import type { Pcm } from '../src/export/audio/mix-types.ts';

const RATE = 48_000;

/** A small deterministic generator of numbers in [0, 1). */
function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function build(seconds: number, sample: (i: number, c: number) => number): Pcm {
  const frames = Math.round(seconds * RATE);
  const channels = [new Float32Array(frames), new Float32Array(frames)];
  for (let i = 0; i < frames; i++) {
    channels[0]![i] = sample(i, 0);
    channels[1]![i] = sample(i, 1);
  }
  return { sampleRate: RATE, channels };
}

const sine = (i: number, db: number, hz: number): number =>
  10 ** (db / 20) * Math.sin((2 * Math.PI * hz * i) / RATE);

/** The signals whose measure is pinned: each exercises another part of the algorithm. */
const SIGNALS: Record<string, () => Pcm> = {
  silence: () => build(3.3, () => 0),
  sine: () => build(7, (i) => sine(i, -20, 997)),
  noise: () => {
    const next = random(1);
    return build(9.1, () => (next() * 2 - 1) * 0.3);
  },
  // Quiet and loud stretches: the quiet ones are gated out (absolute, then relative gate).
  gated: () => {
    const next = random(2);
    return build(14, (i) => {
      const second = Math.floor(i / RATE);
      if (second < 3) return (next() * 2 - 1) * 1e-5;
      if (second < 8) return sine(i, -18, 440);
      if (second < 10) return sine(i, -50, 440);
      return (next() * 2 - 1) * 0.2;
    });
  },
  // A length that is no multiple of a hop (4800 frames) or of a block.
  oddLength: () => {
    const next = random(3);
    const pcm = build(5, (i, c) => (next() * 2 - 1) * (c === 0 ? 0.25 : 0.1) + sine(i, -30, 55));
    return { sampleRate: RATE, channels: pcm.channels.map((c) => c.subarray(0, 5 * RATE - 1234)) };
  },
  // Under one block: no loudness block is complete.
  short: () => build(0.3, (i) => sine(i, -10, 1000)),
  // Louder than full scale: the peak is above 1.
  hot: () => build(4, (i, c) => sine(i, 3, c === 0 ? 300 : 700)),
  mono: () => {
    const pcm = build(4, (i) => sine(i, -14, 250));
    return { sampleRate: RATE, channels: [pcm.channels[0]!] };
  },
  otherRate: () => {
    const frames = 44_100 * 6;
    const next = random(4);
    const channel = new Float32Array(frames);
    for (let i = 0; i < frames; i++) channel[i] = (next() * 2 - 1) * 0.15;
    return { sampleRate: 44_100, channels: [channel, channel.slice()] };
  },
};

/** What `measureLoudness` gave for each signal before the meter was made incremental. */
const GOLDEN: Record<string, LoudnessMeasurement> = {
  silence: { integratedLufs: -Infinity, samplePeak: 0 },
  sine: { integratedLufs: -19.999977305665922, samplePeak: 0.10000000149011612 },
  noise: { integratedLufs: -9.084390976218915, samplePeak: 0.2999999225139618 },
  gated: { integratedLufs: -15.22432045580671, samplePeak: 0.19999924302101135 },
  oddLength: { integratedLufs: -12.998630690051433, samplePeak: 0.28156933188438416 },
  short: { integratedLufs: -Infinity, samplePeak: 0.3162277638912201 },
  hot: { integratedLufs: 2.3675690992786715, samplePeak: 1.4125375747680664 },
  mono: { integratedLufs: -17.85439053756915, samplePeak: 0.19952623546123505 },
  otherRate: { integratedLufs: -15.108877147981389, samplePeak: 0.14999885857105255 },
};

describe('measureLoudness on pinned signals', () => {
  for (const [name, make] of Object.entries(SIGNALS)) {
    it(`gives the pinned result for ${name}`, () => {
      const measured = measureLoudness(make());
      expect(measured).toEqual(GOLDEN[name]);
    });
  }
});

/** The meter's result for `pcm` cut at `cuts` (frame numbers; the last block runs to the end). */
function metered(pcm: Pcm, cuts: readonly number[]): LoudnessMeasurement {
  const meter = new LoudnessMeter(pcm.sampleRate);
  const frames = pcm.channels[0]?.length ?? 0;
  const edges = [0, ...cuts.filter((cut) => cut > 0 && cut < frames), frames];
  for (let i = 0; i + 1 < edges.length; i++) {
    meter.add({
      sampleRate: pcm.sampleRate,
      channels: pcm.channels.map((channel) => channel.subarray(edges[i], edges[i + 1])),
    });
  }
  return meter.finish();
}

/** The ways the signals are cut: where a block ends may fall anywhere in a hop or a filter's tail. */
function splits(frames: number): Record<string, number[]> {
  const every = (size: number): number[] =>
    Array.from({ length: Math.floor(frames / size) }, (_, k) => (k + 1) * size);
  const next = random(frames);
  const scattered: number[] = [];
  for (let at = 0; at < frames; at += 1 + Math.floor(next() * 20_000)) scattered.push(at);
  return {
    whole: [],
    seconds: every(RATE),
    hops: every(4800),
    'one frame past a hop': every(4801),
    'a prime': every(7919),
    tiny: every(97),
    scattered,
    'in two': [Math.floor(frames / 2)],
  };
}

describe('LoudnessMeter', () => {
  for (const [name, make] of Object.entries(SIGNALS)) {
    const pcm = make();
    const frames = pcm.channels[0]?.length ?? 0;
    for (const [how, cuts] of Object.entries(splits(frames))) {
      // Every cut of the tiny split is a block: keep the work of that one small.
      if (how === 'tiny' && frames > 5 * RATE) continue;
      it(`reads ${name} cut ${how} as it reads it whole`, () => {
        expect(metered(pcm, cuts)).toEqual(GOLDEN[name]);
      });
    }
  }

  it('reads nothing as silence', () => {
    expect(new LoudnessMeter(RATE).finish()).toEqual({
      integratedLufs: Number.NEGATIVE_INFINITY,
      samplePeak: 0,
    });
  });

  it('can be asked for the result twice, and added to between', () => {
    const pcm = SIGNALS.noise!();
    const meter = new LoudnessMeter(RATE);
    meter.add({ sampleRate: RATE, channels: pcm.channels.map((c) => c.subarray(0, 100_000)) });
    meter.finish();
    meter.add({ sampleRate: RATE, channels: pcm.channels.map((c) => c.subarray(100_000)) });
    expect(meter.finish()).toEqual(GOLDEN.noise);
  });
});
