import { describe, expect, it } from 'vitest';
import type { GainCurve } from '@ord/core';
import type { Level } from '@ord/core/edit';
import type { MixPlan, Pcm } from '../src/export/audio/mix-types.ts';
import { mix } from '../src/export/audio/mixer.ts';
import type { MixAssets } from '../src/export/audio/mixer.ts';
import { MixFeeder, frameOfMs } from '../src/studio/preview/mix-feeder.ts';
import type { FedChunk } from '../src/studio/preview/mix-feeder.ts';
import { PREVIEW_RATE, PreviewStream, SEAM_FRAMES } from '../src/studio/preview/preview-stream.ts';

const level = (constant = 1, ...curves: GainCurve[]): Level => ({ constant, curves });

/** A click: a decaying 2 kHz burst at the mix's rate. */
function click(): Pcm {
  const data = new Float32Array(2400);
  for (let i = 0; i < data.length; i++) {
    data[i] = Math.exp(-i / 240) * Math.sin((2 * Math.PI * 2000 * i) / PREVIEW_RATE);
  }
  return { sampleRate: PREVIEW_RATE, channels: [data] };
}

/** A sine song at the mix's rate. */
function song(seconds: number): Pcm {
  const data = new Float32Array(Math.round(seconds * PREVIEW_RATE));
  for (let i = 0; i < data.length; i++)
    data[i] = 0.4 * Math.sin((2 * Math.PI * 330 * i) / PREVIEW_RATE);
  return { sampleRate: PREVIEW_RATE, channels: [data, data.slice()] };
}

const ASSETS: MixAssets = { music: song(12), samples: new Map([['hit', click()]]) };

/** A plan `seconds` long: hits every 250 ms and, when `withSong`, the song under them, fading out over its last second. */
function plan(seconds: number, withSong: boolean, from = 0, hits = true): MixPlan {
  const sounds = [];
  for (let at = 0; hits && at < seconds * 1000; at += 250) {
    sounds.push({ at, sample: 'hit', level: level(0.6) });
  }
  return {
    durationMs: seconds * 1000,
    music: withSong
      ? [
          {
            at: 0,
            duration: seconds * 1000,
            from,
            speed: { rate: 1, pitch: 1 },
            level: level(1),
          },
        ]
      : [],
    sounds,
    master: [
      { at: (seconds - 1) * 1000, gain: 1 },
      { at: seconds * 1000, gain: 0 },
    ],
    whooshes: [],
    media: [],
  };
}

/** Everything a feeder gives, until it ends. */
function drain(feeder: MixFeeder, limit = 10_000): FedChunk[] {
  const chunks: FedChunk[] = [];
  for (let i = 0; i < limit; i++) {
    const next = feeder.next();
    if (next === null) return chunks;
    chunks.push(next);
  }
  throw new Error('The feeder did not end.');
}

/** Whether two arrays hold the same samples, bit for bit. */
function sameSamples(a: Float32Array, b: Float32Array): boolean {
  if (a.length !== b.length) return false;
  const x = new Uint32Array(a.buffer, a.byteOffset, a.length);
  const y = new Uint32Array(b.buffer, b.byteOffset, b.length);
  return x.every((value, i) => value === y[i]);
}

function joined(chunks: readonly FedChunk[]): [Float32Array, Float32Array] {
  const total = chunks.reduce((sum, chunk) => sum + chunk.left.length, 0);
  const left = new Float32Array(total);
  const right = new Float32Array(total);
  let at = 0;
  for (const chunk of chunks) {
    left.set(chunk.left, at);
    right.set(chunk.right, at);
    at += chunk.left.length;
  }
  return [left, right];
}

describe('MixFeeder', () => {
  it('mixes the export’s plan sample for sample, whatever the size of the chunks', async () => {
    const whole = plan(5, true);
    const exported = await mix(whole, ASSETS);
    const feeder = new MixFeeder(ASSETS);
    feeder.begin({ gen: 1, mode: 'seek', first: { plan: whole, fromFrame: 0 }, loop: null });
    const chunks = drain(feeder);
    const [left, right] = joined(chunks);
    expect(left.length).toBe(exported.channels[0]!.length);
    expect(sameSamples(left, exported.channels[0]!)).toBe(true);
    expect(sameSamples(right, exported.channels[1]!)).toBe(true);
    expect(chunks[0]!.mode).toBe('seek');
    expect(chunks.slice(1).every((chunk) => chunk.mode === 'append')).toBe(true);
    expect(chunks.map((chunk) => chunk.video)).toEqual(
      chunks.map((_, i) => chunks.slice(0, i).reduce((sum, c) => sum + c.left.length, 0)),
    );
    expect(feeder.ended).toBe(true);
  });

  it('mixes a plan cut at the playhead as the cut plan is mixed, starting at its video frame', async () => {
    // The plan from 2 s on, as the audio schedule cuts it: time 0 is video 2 s.
    const cut = plan(3, true, 2000);
    const exported = await mix(cut, ASSETS);
    const fromFrame = frameOfMs(2000);
    const feeder = new MixFeeder(ASSETS);
    feeder.begin({ gen: 7, mode: 'seek', first: { plan: cut, fromFrame }, loop: null });
    const chunks = drain(feeder);
    expect(chunks[0]!.video).toBe(fromFrame);
    expect(chunks.every((chunk) => chunk.gen === 7)).toBe(true);
    const [left] = joined(chunks);
    expect(sameSamples(left, exported.channels[0]!)).toBe(true);
  });

  it('gives the sounds of a cut the same samples as the whole video has at those times', async () => {
    // Hit sounds do not depend on where the mix starts, so a cut at the playhead hears what the whole mix has there.
    const whole = plan(6, false);
    const exported = await mix(whole, ASSETS);
    // The cut at 2.5 s: its hits are those of the whole plan from then on, shifted.
    const cut: MixPlan = {
      ...whole,
      durationMs: 3500,
      sounds: whole.sounds
        .filter((sound) => sound.at >= 2500)
        .map((sound) => ({ ...sound, at: sound.at - 2500 })),
      master: [
        { at: 2500, gain: 1 },
        { at: 3500, gain: 0 },
      ],
    };
    const feeder = new MixFeeder(ASSETS);
    feeder.begin({
      gen: 1,
      mode: 'seek',
      first: { plan: cut, fromFrame: frameOfMs(2500) },
      loop: null,
    });
    const [left] = joined(drain(feeder));
    const offset = frameOfMs(2500);
    const reference = exported.channels[0]!;
    for (let i = 0; i < left.length; i += 7) {
      expect(left[i]).toBe(reference[offset + i]);
    }
  });

  it('keeps ahead of the stream by its target and says when it has no more', () => {
    const feeder = new MixFeeder(ASSETS);
    feeder.begin({
      gen: 1,
      mode: 'seek',
      first: { plan: plan(2, false), fromFrame: 0 },
      loop: null,
    });
    const sent: FedChunk[] = [];
    expect(feeder.fill(0, 10_000, (chunk) => sent.push(chunk))).toBe(true);
    const frames = sent.reduce((sum, chunk) => sum + chunk.left.length, 0);
    expect(frames).toBeGreaterThanOrEqual(10_000);
    expect(frames).toBeLessThan(10_000 + 4096);
    // Already holding enough: nothing more.
    expect(feeder.fill(20_000, 10_000, () => expect.unreachable())).toBe(true);
    expect(feeder.fill(0, 1_000_000, (chunk) => sent.push(chunk))).toBe(false);
    expect(sent.reduce((sum, chunk) => sum + chunk.left.length, 0)).toBe(2 * PREVIEW_RATE);
  });

  it('plays a loop lap after lap: each lap is the loop’s length, and crosses over its seam', () => {
    const inFrame = frameOfMs(1000);
    const outFrame = frameOfMs(2000);
    const feeder = new MixFeeder(ASSETS);
    feeder.begin({
      gen: 1,
      mode: 'seek',
      first: { plan: plan(5, true, 1500), fromFrame: frameOfMs(1500) },
      loop: { inFrame, outFrame, plan: { plan: plan(4, true, 1000), fromFrame: inFrame } },
    });
    const chunks: FedChunk[] = [];
    let frames = 0;
    while (frames < 3 * PREVIEW_RATE) {
      const next = feeder.next();
      expect(next).not.toBeNull();
      chunks.push(next!);
      frames += next!.left.length;
    }
    // The first lap runs from 1.5 s to the end of the loop and a seam past it; the next laps start at the loop's start.
    const laps = chunks.filter((chunk) => chunk.mode === 'loop');
    expect(laps.length).toBeGreaterThanOrEqual(2);
    expect(laps.every((chunk) => chunk.video === inFrame)).toBe(true);
    const before = chunks.slice(0, chunks.indexOf(laps[0]!));
    const firstLap = before.reduce((sum, chunk) => sum + chunk.left.length, 0);
    expect(firstLap).toBe(outFrame + SEAM_FRAMES - frameOfMs(1500));
    // A whole lap is the loop's length (its seam is crossed over the next lap's start).
    const second = chunks.slice(chunks.indexOf(laps[0]!), chunks.indexOf(laps[1]!));
    expect(second.reduce((sum, chunk) => sum + chunk.left.length, 0)).toBe(
      outFrame - inFrame + SEAM_FRAMES,
    );
  });

  it('plays a loop through the stream without a click or a gap at the turns', () => {
    const inFrame = frameOfMs(1000);
    const outFrame = frameOfMs(2000);
    const feeder = new MixFeeder(ASSETS);
    // Music only, so that a click would be the join's.
    feeder.begin({
      gen: 1,
      mode: 'seek',
      first: { plan: plan(5, true, 1500, false), fromFrame: frameOfMs(1500) },
      loop: { inFrame, outFrame, plan: { plan: plan(4, true, 1000, false), fromFrame: inFrame } },
    });
    const stream = new PreviewStream();
    stream.setPlaying(true);
    const heard: number[] = [];
    const left = new Float32Array(480);
    const right = new Float32Array(480);
    let turns = 0;
    let last: number | null = null;
    for (let i = 0; i < 400 && turns < 3; i++) {
      feeder.fill(stream.buffered, 20_000, (chunk) => stream.push(chunk));
      stream.read(left, right, 480);
      heard.push(...left);
      const video = stream.video!;
      if (last !== null && video < last) turns++;
      last = video;
    }
    expect(turns).toBe(3);
    expect(stream.starved).toBe(false);
    // The song is a sine: the steepest it is by itself is known, and a click at a turn would show as a larger step
    // (the two laps are other phases of the sine, which cross in equal power).
    let worst = 0;
    for (let i = 1; i < heard.length; i++)
      worst = Math.max(worst, Math.abs(heard[i]! - heard[i - 1]!));
    expect(worst).toBeLessThan(1.5 * 0.4 * 2 * Math.PI * (330 / PREVIEW_RATE));
  });

  it('stops at the target even when handing a chunk over empties its buffers', () => {
    const feeder = new MixFeeder(ASSETS);
    feeder.begin({
      gen: 1,
      mode: 'seek',
      first: { plan: plan(10, true), fromFrame: 0 },
      loop: null,
    });
    let frames = 0;
    let chunks = 0;
    // A message to a worker transfers the buffers: the chunk is empty afterwards.
    const more = feeder.fill(0, 20_000, (chunk) => {
      frames += chunk.left.length;
      chunks++;
      structuredClone(chunk, { transfer: [chunk.left.buffer, chunk.right.buffer] });
    });
    expect(more).toBe(true);
    expect(frames).toBeGreaterThanOrEqual(20_000);
    expect(frames).toBeLessThan(20_000 + 8192);
    expect(feeder.ended).toBe(false);
    expect(chunks).toBeGreaterThan(0);
  });
});
