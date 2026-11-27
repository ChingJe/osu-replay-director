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

type Step =
  | { read: number }
  | { gain: number; mix: number; measured?: boolean }
  | { push: 'splice' | 'seek' | 'append'; mix: number; video: number };

/**
 * Plays a stream through `steps`: a first project (mix 1) at gain `gains[1]`, whose sound is
 * made so that every project is at -20 dBFS at its own gain in `gains`. Returns what was heard
 * from 500 frames before frame 30000 on, and the level of the sound before it.
 */
function play(
  gains: Record<number, number>,
  steps: Step[],
): { heard: Float32Array; before: Float32Array } {
  const stream = new PreviewStream();
  stream.setNormalization(gains[1]!, true, 1, true);
  stream.setPlaying(true);
  const heard: number[] = [];
  const left = new Float32Array(128);
  const right = new Float32Array(128);
  const read = (frames: number): void => {
    for (let done = 0; done < frames;) {
      const count = Math.min(128, frames - done);
      stream.read(left, right, count);
      heard.push(...left.subarray(0, count));
      done += count;
    }
  };
  const first = 0.1 / gains[1]!;
  stream.push({
    gen: 1,
    mix: 1,
    video: 0,
    left: noise(PREVIEW_RATE, first, 1),
    right: noise(PREVIEW_RATE, first, 2),
    mode: 'append',
  });
  let seed = 10;
  for (const step of steps) {
    if ('read' in step) read(step.read);
    else if ('gain' in step) {
      stream.setNormalization(step.gain, true, step.mix, step.measured ?? true);
    } else {
      const rms = 0.1 / gains[step.mix]!;
      seed += 2;
      stream.push({
        gen: 1,
        mix: step.mix,
        video: step.video,
        left: noise(PREVIEW_RATE, rms, seed),
        right: noise(PREVIEW_RATE, rms, seed + 1),
        mode: step.push,
      });
    }
  }
  const all = Float32Array.from(heard);
  return { heard: all.subarray(29_500), before: all.subarray(25_000, 29_500) };
}

/** The loudest millisecond and the largest step between neighbouring milliseconds, in dB. */
function worstOf(heard: Float32Array): { loudest: number; step: number } {
  const levels = millisecondLevels(heard);
  let step = 0;
  for (let k = 1; k < levels.length; k++)
    step = Math.max(step, Math.abs(levels[k]! - levels[k - 1]!));
  return { loudest: Math.max(...levels), step };
}

describe('several edits ahead of the playhead, and gains that move meanwhile', () => {
  const high = 4;
  const low = high / 10 ** (18 / 20);
  const directions = [
    ['louder mix', high, low],
    ['quieter mix', low, high],
  ] as const;

  for (const [name, from, to] of directions) {
    for (const edits of [2, 3]) {
      it(`${name}: ${edits} splices before the first join keep every gain`, () => {
        const gains = { 1: from, 2: to, 3: to, 4: to };
        const steps: Step[] = [
          { gain: to, mix: 2 },
          { gain: to, mix: 3 },
          { gain: to, mix: 4 },
        ];
        steps.push({ read: 29_000 });
        steps.push({ push: 'splice', mix: 2, video: 30_000 });
        steps.push({ read: 30 });
        steps.push({ push: 'splice', mix: 3, video: 30_000 + 150 });
        if (edits === 3) {
          steps.push({ read: 30 });
          steps.push({ push: 'splice', mix: 4, video: 30_000 + 300 });
        }
        steps.push({ read: 6000 });
        const { heard, before } = play(gains, steps);
        const worst = worstOf(heard);
        expect(worst.loudest).toBeLessThan(Math.max(...millisecondLevels(before)) + 1);
        expect(worst.step).toBeLessThan(5);
      });
    }

    it(`${name}: a splice of the sound that is heard, with the gain still ramping`, () => {
      const gains = { 1: to };
      const { heard } = play(gains, [
        { read: 29_000 },
        { gain: from, mix: 1 },
        { read: 400 },
        { push: 'splice', mix: 1, video: 30_000 },
        { read: 200 },
        { push: 'splice', mix: 1, video: 30_000 + 100 },
        { read: 6000 },
      ]);
      const control = play(gains, [{ read: 29_000 }, { gain: from, mix: 1 }, { read: 6600 }]);
      const smooth = (samples: Float32Array): number[] => {
        const out: number[] = [];
        for (let s = 0; s + 240 <= samples.length; s += 240) {
          let e = 0;
          for (let k = 0; k < 240; k++) e += samples[s + k]! ** 2;
          out.push(10 * Math.log10(e / 240 + 1e-12));
        }
        return out;
      };
      const a = smooth(heard);
      const b = smooth(control.heard);
      for (let k = 0; k < Math.min(a.length, b.length); k++) {
        // Two noises that cross dip by about 3 dB; a gain applied twice is far more.
        expect(Math.abs(a[k]! - b[k]!), `window ${k}`).toBeLessThan(4.5);
      }
    });

    it(`${name}: a measure that arrives between the fold and the join`, () => {
      const gains = { 1: from, 2: to, 3: to };
      const { heard, before } = play(gains, [
        { gain: from, mix: 2, measured: false },
        { read: 29_000 },
        { push: 'splice', mix: 2, video: 30_000 },
        { read: 30 },
        { gain: to, mix: 3 },
        { push: 'splice', mix: 3, video: 30_000 + 150 },
        { read: 100 },
        { gain: to, mix: 2 },
        { read: 6000 },
      ]);
      const worst = worstOf(heard);
      expect(worst.loudest).toBeLessThan(Math.max(...millisecondLevels(before)) + 1);
    });

    it(`${name}: a ramp in progress at the join and at a fold`, () => {
      const mid = Math.sqrt(from * to);
      const gains = { 1: mid, 2: to, 3: to };
      const { heard, before } = play(gains, [
        { gain: to, mix: 2 },
        { gain: to, mix: 3 },
        { read: 29_600 },
        // The gain of the sound that is heard is on its way (100 ms) when its sound is crossed out.
        { gain: mid, mix: 1 },
        { read: 200 },
        { push: 'splice', mix: 2, video: 30_000 },
        { read: 250 },
        { push: 'splice', mix: 3, video: 30_000 + 300 },
        { read: 6000 },
      ]);
      const worst = worstOf(heard);
      expect(worst.loudest).toBeLessThan(Math.max(...millisecondLevels(before)) + 1);
      expect(worst.step).toBeLessThan(5);
    });
  }
});

describe('the crossing flag of a block', () => {
  it('is set when a crossing was played at any point of the block, not only at its end', () => {
    const stream = new PreviewStream();
    stream.setNormalization(1, true, 1, true);
    stream.setPlaying(true);
    const sound = (mix: number, mode: 'append' | 'splice', video: number) =>
      stream.push({
        gen: 1,
        mix,
        video,
        left: noise(PREVIEW_RATE, 0.1, mix),
        right: noise(PREVIEW_RATE, 0.1, mix + 9),
        mode,
      });
    sound(1, 'append', 0);
    stream.setNormalization(0.5, true, 2, true);
    const left = new Float32Array(2000);
    const right = new Float32Array(2000);
    stream.read(left, right, 1000);
    expect(stream.crossing).toBe(false);
    sound(2, 'splice', 1200);
    // The crossing (480 frames) is entirely inside this block.
    stream.read(left, right, 2000);
    expect(stream.crossing).toBe(true);
    stream.read(left, right, 100);
    expect(stream.crossing).toBe(false);
  });
});
