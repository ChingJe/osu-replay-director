/**
 * The loudness meter's state at the end of a hop: a meter that goes on from a checkpoint measures
 * the rest exactly as one that went on from the start, and a filter that has rung out holds no
 * subnormal numbers (which a processor computes ten times slower than the others) while the
 * measure stays what a plain filter gives.
 */
import { describe, expect, it } from 'vitest';
import {
  LoudnessMeter,
  kWeightingFilters,
  measureLoudness,
  sameState,
} from '../src/export/audio/loudness.ts';
import type { LoudnessMeasurement } from '../src/export/audio/loudness.ts';
import type { Pcm } from '../src/export/audio/mix-types.ts';

const RATE = 48_000;
const HOP = 4800;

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

const slice = (pcm: Pcm, from: number, to: number): Pcm => ({
  sampleRate: pcm.sampleRate,
  channels: pcm.channels.map((channel) => channel.subarray(from, to)),
});

describe('LoudnessMeter checkpoints', () => {
  it('goes on from a checkpoint exactly as the whole measure goes on', () => {
    const next = random(3);
    const pcm = build(9, (i) => (next() * 2 - 1) * (0.05 + 0.4 * Math.abs(Math.sin(i / 90_000))));
    const whole = new LoudnessMeter(RATE);
    whole.add(pcm);
    for (const hops of [1, 7, 10, 25, 61]) {
      const cut = hops * HOP;
      const first = new LoudnessMeter(RATE);
      first.add(slice(pcm, 0, cut));
      const taken = first.checkpoint();
      const resumed = LoudnessMeter.resumed(RATE, taken, first.blockPowers);
      resumed.add(slice(pcm, cut, pcm.channels[0]!.length));
      expect(resumed.finish()).toEqual(whole.finish());
      expect(resumed.blockPowers).toEqual(whole.blockPowers);
    }
  });

  it('reports where two meters are the same, and that they stay the same', () => {
    const next = random(4);
    const burst = build(3, () => (next() * 2 - 1) * 0.3);
    const quiet = build(6, () => 0);
    const a = new LoudnessMeter(RATE);
    const b = new LoudnessMeter(RATE);
    a.add(build(1, () => 0.2));
    b.add(build(1, () => 0.9));
    a.add(burst);
    b.add(burst);
    // The same sound has gone through both for a while, but the filters are not quite alike yet…
    const early = [a.checkpoint(), b.checkpoint()] as const;
    expect(sameState(early[0], early[1])).toBe(false);
    // …after the filters ring out they are: the same bits, though the sound before differed.
    a.add(quiet);
    b.add(quiet);
    expect(sameState(a.checkpoint(), b.checkpoint())).toBe(true);
  });

  it('takes a checkpoint only at the end of a hop', () => {
    const meter = new LoudnessMeter(RATE);
    meter.add(build(0.02, () => 0.1));
    expect(() => meter.checkpoint()).toThrow();
  });

  it('returns the peak of the piece it is given', () => {
    const meter = new LoudnessMeter(RATE);
    expect(meter.add(build(0.5, (i) => (i === 100 ? -0.7 : 0.1)))).toBeCloseTo(0.7, 6);
    expect(meter.add(build(0.5, () => 0.2))).toBeCloseTo(0.2, 6);
    expect(meter.peak).toBeCloseTo(0.7, 6);
  });
});

/** The measure with a plain filter: no state is set to 0 (what the meter did before it did). */
function plainMeasure(pcm: Pcm): LoudnessMeasurement {
  const [f, g] = kWeightingFilters(pcm.sampleRate);
  const hop = Math.round((pcm.sampleRate * 0.4) / 4);
  const frames = pcm.channels[0]!.length;
  const hops: number[] = [];
  const sums = pcm.channels.map(() => 0);
  const state = pcm.channels.map(() => ({ x1: 0, x2: 0, y1: 0, y2: 0, z1: 0, z2: 0 }));
  let peak = 0;
  for (let i = 0; i < frames; i++) {
    let energy = 0;
    pcm.channels.forEach((channel, c) => {
      const s = state[c]!;
      const x = channel[i]!;
      peak = Math.max(peak, Math.abs(x));
      const y = f.b0 * x + f.b1 * s.x1 + f.b2 * s.x2 - f.a1 * s.y1 - f.a2 * s.y2;
      s.x2 = s.x1;
      s.x1 = x;
      const z = g.b0 * y + g.b1 * s.y1 + g.b2 * s.y2 - g.a1 * s.z1 - g.a2 * s.z2;
      s.y2 = s.y1;
      s.y1 = y;
      s.z2 = s.z1;
      s.z1 = z;
      sums[c]! += z * z;
      if ((i + 1) % hop === 0) energy += sums[c]!;
    });
    if ((i + 1) % hop === 0) {
      hops.push(energy);
      sums.fill(0);
    }
  }
  const powers: number[] = [];
  for (let k = 3; k < hops.length; k++) {
    powers.push((hops[k]! + hops[k - 1]! + hops[k - 2]! + hops[k - 3]!) / (hop * 4));
  }
  const loud = (p: number): number => -0.691 + 10 * Math.log10(p);
  const absolute = powers.filter((p) => loud(p) > -70);
  if (absolute.length === 0) return { integratedLufs: -Infinity, samplePeak: peak };
  const mean = (values: number[]): number => values.reduce((a, v) => a + v, 0) / values.length;
  const gate = loud(mean(absolute)) - 10;
  return { integratedLufs: loud(mean(absolute.filter((p) => loud(p) > gate))), samplePeak: peak };
}

describe('LoudnessMeter on sound that rings out', () => {
  const next = random(9);
  const SIGNALS: Record<string, () => Pcm> = {
    silence: () => build(4, () => 0),
    // Far under the gate, and under a float's smallest normal number.
    nearSilence: () => build(4, () => (next() * 2 - 1) * 1e-30),
    fullScaleNoise: () => build(5, () => next() * 2 - 1),
    sine: () => build(6, (i) => 0.3 * Math.sin((2 * Math.PI * 440 * i) / RATE)),
    clicksInSilence: () => build(12, (i) => (i % 19_200 < 200 ? 0.5 * Math.sin(i * 0.3) : 0)),
    oneClickThenSilence: () => build(14, (i) => (i < 300 ? 0.8 * Math.sin(i * 0.2) : 0)),
    ditheredClicks: () => build(8, (i) => (i % 19_200 < 200 ? 0.5 : (next() - 0.5) * 1e-9)),
    gated: () =>
      build(10, (i) => (i < 4 * RATE ? 0.2 * Math.sin(i / 30) : 1e-4 * Math.sin(i / 10))),
  };

  for (const [name, make] of Object.entries(SIGNALS)) {
    it(`measures ${name} as a plain filter does`, () => {
      const pcm = make();
      const got = measureLoudness(pcm);
      const expected = plainMeasure(pcm);
      expect(got.samplePeak).toBe(expected.samplePeak);
      if (Number.isFinite(expected.integratedLufs)) {
        expect(Math.abs(got.integratedLufs - expected.integratedLufs)).toBeLessThan(1e-9);
      } else {
        expect(got.integratedLufs).toBe(expected.integratedLufs);
      }
    });
  }

  it('holds no subnormal number once it has rung out', () => {
    const meter = new LoudnessMeter(RATE);
    meter.add(build(14, (i) => (i < 300 ? 0.8 * Math.sin(i * 0.2) : 0)));
    const { state } = meter.checkpoint();
    for (const value of state) {
      expect(value === 0 || Math.abs(value) >= 1e-100).toBe(true);
    }
  });
});
