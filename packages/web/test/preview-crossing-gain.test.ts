import { describe, expect, it } from 'vitest';
import { PREVIEW_RATE, PreviewStream } from '../src/studio/preview/preview-stream.ts';

/** Deterministic white noise of RMS `rms`. */
function noise(frames: number, rms: number, seed: number): Float32Array {
  let state = seed;
  const out = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    state = (Math.imul(state, 1103515245) + 12345) >>> 0;
    out[i] = rms * ((state / 2 ** 32) * 2 - 1) * Math.sqrt(3);
  }
  return out;
}

/** The loudest 1 ms RMS of `samples`, in dB. */
function loudestMs(samples: Float32Array): number {
  const block = PREVIEW_RATE / 1000;
  let worst = -Infinity;
  for (let s = 0; s + block <= samples.length; s += block) {
    let energy = 0;
    for (let k = 0; k < block; k++) energy += samples[s + k]! ** 2;
    worst = Math.max(worst, 10 * Math.log10(energy / block));
  }
  return worst;
}

/**
 * A project heard at gain `from` (its sound is made so that the output is at -20 dBFS), then a
 * spliced-in project whose measured gain `to` is known before the join; the output around the join.
 */
function joinWith(from: number, to: number): Float32Array {
  const stream = new PreviewStream();
  stream.setNormalization(from, true, 1, true);
  stream.setPlaying(true);
  const oldRms = 0.1 / from;
  const newRms = 0.1 / to;
  stream.push({
    gen: 1,
    mix: 1,
    video: 0,
    left: noise(PREVIEW_RATE, oldRms, 1),
    right: noise(PREVIEW_RATE, oldRms, 2),
    mode: 'append',
  });
  const left = new Float32Array(128);
  const right = new Float32Array(128);
  for (let i = 0; i < 200; i++) stream.read(left, right, 128);
  stream.setNormalization(to, true, 2, true);
  stream.push({
    gen: 1,
    mix: 2,
    video: 30_000,
    left: noise(PREVIEW_RATE, newRms, 3),
    right: noise(PREVIEW_RATE, newRms, 4),
    mode: 'splice',
  });
  const heard: number[] = [];
  for (let i = 0; i < 40; i++) {
    stream.read(left, right, 128);
    heard.push(...left);
  }
  // The join is at stream frame 30000; 200 reads of 128 are 25600 frames before it: 480 frames
  // of the old sound, the crossing (480), then 240 of the new one.
  return Float32Array.from(heard).subarray(30_000 - 25_600 - 480, 30_000 - 25_600 + 480 + 240);
}

describe('a measured gain known before a join', () => {
  // 18 dB between the two gains.
  const high = 4;
  const low = high / 10 ** (18 / 20);
  it.each([
    ['louder mix (lower gain)', high, low],
    ['quieter mix (higher gain)', low, high],
  ])('does not bump while the sounds cross: %s', (_name, from, to) => {
    const heard = joinWith(from, to);
    const settled = Math.max(loudestMs(heard.subarray(0, 480)), loudestMs(heard.subarray(960)));
    expect(loudestMs(heard.subarray(480, 960))).toBeLessThan(settled + 1);
  });
});
