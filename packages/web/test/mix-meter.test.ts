import { describe, expect, it } from 'vitest';
import type { Level } from '@ord/core/edit';
import { METER_BLOCK, peaksOf } from '../src/export/audio/mix-meter.ts';
import { MixRenderer } from '../src/export/audio/mix-render.ts';
import type { MixAssets } from '../src/export/audio/mixer.ts';
import type { MixPlan, Pcm } from '../src/export/audio/mix-types.ts';
import { MixFeeder } from '../src/studio/preview/mix-feeder.ts';
import { LevelBank } from '../src/studio/preview/level-bank.ts';
import { PREVIEW_RATE } from '../src/studio/preview/preview-stream.ts';

const level = (constant = 1): Level => ({ constant, curves: [] });

/** A decaying 2 kHz burst. */
function click(): Pcm {
  const data = new Float32Array(2400);
  for (let i = 0; i < data.length; i++) {
    data[i] = Math.exp(-i / 240) * Math.sin((2 * Math.PI * 2000 * i) / PREVIEW_RATE);
  }
  return { sampleRate: PREVIEW_RATE, channels: [data] };
}

/** A sine song, `seconds` long. */
function song(seconds: number): Pcm {
  const data = new Float32Array(Math.round(seconds * PREVIEW_RATE));
  for (let i = 0; i < data.length; i++)
    data[i] = 0.4 * Math.sin((2 * Math.PI * 330 * i) / PREVIEW_RATE);
  return { sampleRate: PREVIEW_RATE, channels: [data, data.slice()] };
}

const ASSETS: MixAssets = {
  music: song(6),
  samples: new Map([
    ['hit', click()],
    ['voice', song(1)],
  ]),
};

/**
 * Three seconds of the song on track `a1` from the start, clicks of `a2` after the first
 * second, a sound file of `a3` and a loop of `a2` that rings through the middle.
 */
function plan(): MixPlan {
  const sounds = [];
  for (let at = 1000; at < 3000; at += 250) {
    sounds.push({ track: 'a2', at, sample: 'hit', level: level(0.6) });
  }
  sounds.push({ track: 'a2', at: 500, sample: 'hit', level: level(0.3), loopUntil: 900, rate: 1 });
  sounds.push({ track: 'a4', at: 2000, sample: 'voice', level: level(0.5) });
  return {
    durationMs: 3000,
    music: [
      {
        track: 'a1',
        at: 0,
        duration: 3000,
        from: 0,
        speed: { rate: 1, pitch: 1 },
        level: level(0.8),
      },
    ],
    sounds,
    media: [
      {
        track: 'a3',
        at: 1500,
        duration: 500,
        sample: 'voice',
        from: 0,
        speed: 1,
        keepPitch: true,
        level: level(0.7),
      },
      // A cue that belongs to no track still sounds.
      {
        at: 2500,
        duration: 200,
        sample: 'voice',
        from: 0,
        speed: 1,
        keepPitch: true,
        level: level(0.2),
      },
    ],
  };
}

/** The whole plan rendered in blocks of `block` frames. */
function render(metered: boolean, block: number) {
  const renderer = new MixRenderer(plan(), ASSETS, metered);
  const left: Float32Array[] = [];
  const right: Float32Array[] = [];
  const levels = [];
  while (renderer.position < renderer.length) {
    const [l, r] = renderer.render(block);
    left.push(l);
    right.push(r);
    levels.push(renderer.lastLevels);
  }
  const join = (parts: Float32Array[]): Float32Array => {
    const out = new Float32Array(parts.reduce((sum, part) => sum + part.length, 0));
    let at = 0;
    for (const part of parts) {
      out.set(part, at);
      at += part.length;
    }
    return out;
  };
  return { left: join(left), right: join(right), levels };
}

/** Whether two arrays hold the same samples, bit for bit. */
function sameSamples(a: Float32Array, b: Float32Array): boolean {
  if (a.length !== b.length) return false;
  const x = new Uint32Array(a.buffer, a.byteOffset, a.length);
  const y = new Uint32Array(b.buffer, b.byteOffset, b.length);
  return x.every((value, i) => value === y[i]);
}

describe('metering the mix', () => {
  it('leaves the samples bit for bit as they are without it, in any block size', () => {
    for (const block of [1024, 4096, 3001]) {
      const plain = render(false, block);
      const metered = render(true, block);
      expect(plain.left.length).toBeGreaterThan(100_000);
      expect(sameSamples(metered.left, plain.left)).toBe(true);
      expect(sameSamples(metered.right, plain.right)).toBe(true);
    }
  });

  it('reports nothing when it is off', () => {
    expect(render(false, 4096).levels.every((levels) => levels === null)).toBe(true);
  });

  it('reports the peak of the whole mix and of each track per block', () => {
    const { left, right, levels } = render(true, 4096);
    const master = levels.flatMap((entry) => [...entry!.master]);
    expect(master).toEqual([...peaksOf([left, right], left.length)]);
    const tracks = levels.map((entry) => entry!.tracks);
    const names = new Set(tracks.flatMap((entry) => Object.keys(entry)));
    // The cue that belongs to no track is in the mix only.
    expect([...names].sort()).toEqual(['a1', 'a2', 'a3', 'a4']);
    const peak = (name: string, from: number, to: number): number => {
      const k0 = Math.floor((from * PREVIEW_RATE) / 1000 / METER_BLOCK);
      const k1 = Math.floor((to * PREVIEW_RATE) / 1000 / METER_BLOCK);
      const series = tracks.flatMap((entry) => [...(entry[name] ?? new Float32Array(4))]);
      return Math.max(...series.slice(k0, k1));
    };
    // The song sounds from the start at 0.8 of 0.4; the sound file only from 1.5 s to 2 s.
    expect(peak('a1', 100, 400)).toBeCloseTo(0.32, 2);
    expect(peak('a3', 100, 1400)).toBe(0);
    expect(peak('a3', 1600, 1900)).toBeCloseTo(0.28, 2);
    expect(peak('a4', 100, 1900)).toBe(0);
    expect(peak('a4', 2100, 2300)).toBeGreaterThan(0);
    // A track that sounds nothing in a stretch is zero there.
    expect(peak('a2', 100, 400)).toBe(0);
    expect(peak('a2', 1000, 1200)).toBeGreaterThan(0.1);
  });
});

describe('the feeder’s levels', () => {
  it('come with each chunk, and the chunks are the same sound as without them', () => {
    const run = (metered: boolean) => {
      const feeder = new MixFeeder(ASSETS, metered);
      feeder.begin({
        gen: 1,
        mix: 1,
        mode: 'seek',
        first: { plan: plan(), fromFrame: 0 },
        loop: null,
      });
      const chunks = [];
      for (let chunk = feeder.next(); chunk !== null; chunk = feeder.next()) chunks.push(chunk);
      return chunks;
    };
    const plain = run(false);
    const metered = run(true);
    expect(plain.every((chunk) => chunk.levels === null)).toBe(true);
    expect(metered.length).toBe(plain.length);
    metered.forEach((chunk, i) => {
      expect(chunk.levels).not.toBeNull();
      expect(chunk.levels!.master.length).toBe(Math.ceil(chunk.left.length / METER_BLOCK));
      expect(sameSamples(chunk.left, plain[i]!.left)).toBe(true);
      expect(sameSamples(chunk.right, plain[i]!.right)).toBe(true);
    });
  });
});

describe('the bank of levels', () => {
  const report = (video: number, peaks: number[], gen = 1) => ({
    type: 'levels' as const,
    gen,
    video,
    master: Float32Array.from(peaks),
    tracks: { a1: Float32Array.from(peaks.map((peak) => peak / 2)) },
  });

  it('answers with the block of the frame heard, and null beyond what it holds', () => {
    const bank = new LevelBank();
    bank.push(report(0, [0.1, 0.2, 0.3, 0.4]));
    bank.push(report(4096, [0.5, 0.6, 0.7, 0.8]));
    expect(bank.at(0, 1)?.master).toBeCloseTo(0.1);
    expect(bank.at(0, 1)?.tracks.a1).toBeCloseTo(0.05);
    expect(bank.at(2 * METER_BLOCK + 5, 1)?.master).toBeCloseTo(0.3);
    expect(bank.at(4096 + METER_BLOCK, 1)?.master).toBeCloseTo(0.6);
    expect(bank.at(9000, 1)).toBeNull();
    expect(bank.at(-1, 1)).toBeNull();
    bank.clear();
    expect(bank.at(0, 1)).toBeNull();
  });

  it('prefers the newest report when a frame was mixed twice (an edit)', () => {
    const bank = new LevelBank();
    bank.push(report(0, [0.1, 0.1, 0.1, 0.1]));
    bank.push(report(1024, [0.9, 0.9]));
    expect(bank.at(100, 1)?.master).toBeCloseTo(0.1);
    expect(bank.at(1100, 1)?.master).toBeCloseTo(0.9);
  });

  it('answers only for the mixing being heard: another one’s peaks are for other sound', () => {
    const bank = new LevelBank();
    // The mixing before a seek (gen 1) covered the same frames as the one after it (gen 2).
    bank.push(report(0, [0.9, 0.9, 0.9, 0.9], 1));
    bank.push(report(8192, [0.2, 0.2, 0.2, 0.2], 2));
    expect(bank.at(100, 1)?.master).toBeCloseTo(0.9);
    // Heard sound of gen 2 at a frame only gen 1 covers: nothing, not the old mixing's peak.
    expect(bank.at(100, 2)).toBeNull();
    expect(bank.at(8192 + 100, 2)?.master).toBeCloseTo(0.2);
    expect(bank.at(8192 + 100, 1)).toBeNull();
    // Before any sound is heard there is no mixing to answer for.
    expect(bank.at(100, null)).toBeNull();
  });
});
