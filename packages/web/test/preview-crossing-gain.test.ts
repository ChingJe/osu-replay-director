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

/** The 1 ms RMS levels of `samples`, in dB. */
function millisecondLevels(samples: Float32Array): number[] {
  const block = PREVIEW_RATE / 1000;
  const levels: number[] = [];
  for (let s = 0; s + block <= samples.length; s += block) {
    let energy = 0;
    for (let k = 0; k < block; k++) energy += samples[s + k]! ** 2;
    levels.push(10 * Math.log10(energy / block + 1e-12));
  }
  return levels;
}

/**
 * The join of a project at gain `to` after one at gain `from` (an 18 dB step known before the
 * join), and then another edit (a project with the same gain as the second) that arrives `at`
 * frames into the 480 frames of the crossing, by a splice or a seek. What is heard from before
 * the join to well after the edit.
 */
function editInCrossing(
  from: number,
  to: number,
  mode: 'splice' | 'seek',
  at: number,
): { heard: Float32Array; before: Float32Array } {
  const stream = new PreviewStream();
  stream.setNormalization(from, true, 1, true);
  stream.setPlaying(true);
  const rmsOf = (gain: number): number => 0.1 / gain;
  const push = (mix: number, video: number, gain: number, how: 'splice' | 'append' | 'seek') =>
    stream.push({
      gen: 1,
      mix,
      video,
      left: noise(PREVIEW_RATE, rmsOf(gain), mix * 2),
      right: noise(PREVIEW_RATE, rmsOf(gain), mix * 2 + 1),
      mode: how,
    });
  push(1, 0, from, 'append');
  const left = new Float32Array(128);
  const right = new Float32Array(128);
  const heard: number[] = [];
  const read = (frames: number): void => {
    for (let done = 0; done < frames;) {
      const count = Math.min(128, frames - done);
      stream.read(left, right, count);
      heard.push(...left.subarray(0, count));
      done += count;
    }
  };
  read(30_000 - 480);
  stream.setNormalization(to, true, 2, true);
  push(2, 30_000, to, 'splice');
  read(480 + at);
  stream.setNormalization(to, true, 3, true);
  if (mode === 'splice') push(3, 30_000 + at + 100, to, 'splice');
  else push(3, 200_000, to, 'seek');
  read(4000);
  const all = Float32Array.from(heard);
  return { heard: all.subarray(30_000 - 480), before: all.subarray(30_000 - 4800, 30_000 - 480) };
}

describe('an edit that arrives while a crossing is being played', () => {
  const high = 4;
  const low = high / 10 ** (18 / 20);
  for (const [name, from, to] of [
    ['louder mix', high, low],
    ['quieter mix', low, high],
  ] as const) {
    for (const mode of ['splice', 'seek'] as const) {
      for (const at of [0, 100, 240, 450]) {
        it(`keeps both sides at their own gain: ${name}, a ${mode} ${at} frames in`, () => {
          const { heard, before } = editInCrossing(from, to, mode, at);
          const levels = millisecondLevels(heard);
          const settled = Math.max(...millisecondLevels(before));
          expect(Math.max(...levels)).toBeLessThan(settled + 1);
          if (mode === 'splice') {
            // No step in the envelope: neighbouring milliseconds stay within noise of each other.
            for (let k = 1; k < levels.length; k++) {
              expect(Math.abs(levels[k]! - levels[k - 1]!), `ms ${k}`).toBeLessThan(5);
            }
          }
        });
      }
    }
  }
});
