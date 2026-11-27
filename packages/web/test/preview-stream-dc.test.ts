/**
 * Crossings and gains checked with constant (DC) sound, where any jump between neighbouring
 * frames is a click: edits that start inside an earlier edit's crossing (still to play, or half
 * played), a measure that arrives while the read position sits on the first frame of the project
 * it belongs to, a gain that is half way through a ramp when the next project joins, and a burst
 * of edits a few frames apart. Every project's sound is a DC level made so that it is 0.1 at its
 * true gain, so at any gain the stream may choose the output stays within 0.1.
 */
import { describe, expect, it } from 'vitest';
import { PreviewStream, SEAM_FRAMES } from '../src/studio/preview/preview-stream.ts';
import type { JoinMode } from '../src/studio/preview/preview-stream.ts';

/** The fastest a crossing between levels 0.1 and -0.1 moves, per frame. */
const SLOPE = 0.2 / SEAM_FRAMES;

function dc(mix: number, video: number, frames: number, value: number, mode: JoinMode) {
  return {
    gen: 1,
    mix,
    video,
    left: new Float32Array(frames).fill(value),
    right: new Float32Array(frames).fill(value),
    mode,
  };
}

/** Reads `frames` frames in one call and keeps the left channel in `out`. */
function read(stream: PreviewStream, frames: number, out: number[]): void {
  const left = new Float32Array(frames);
  const right = new Float32Array(frames);
  stream.read(left, right, frames);
  for (const v of left) out.push(v);
}

function steepest(out: readonly number[], from: number, to: number): number {
  let best = 0;
  for (let i = Math.max(1, from); i < to; i++)
    best = Math.max(best, Math.abs(out[i]! - out[i - 1]!));
  return best;
}

describe('an edit that starts inside an earlier edit’s crossing', () => {
  /** A is +0.1, the first edit B is -0.1 (the sharpest change there is), the second edit C is +0.1. */
  function play(cOffset: number, playedOfB: number): number[] {
    const stream = new PreviewStream();
    for (const mix of [1, 2, 3]) stream.setNormalization(1, true, mix, true);
    stream.setPlaying(true);
    stream.push(dc(1, 0, 48_000, 0.1, 'append'));
    const out: number[] = [];
    read(stream, 1000, out);
    stream.push(dc(2, 5000, 20_000, -0.1, 'splice'));
    if (playedOfB > 0) read(stream, 4000 + playedOfB, out);
    stream.push(dc(3, 5000 + cOffset, 20_000, 0.1, 'splice'));
    read(stream, 10_000 - out.length, out);
    return out;
  }

  for (const [name, offset, played] of [
    ['inside it, none of it played', 200, 0],
    ['inside it, a hundred frames of it played', 100, 100],
    ['at the same start, a hundred frames of it played', 0, 100],
    ['near its end, none of it played', 470, 0],
  ] as const) {
    it(`moves no faster than a crossing does: ${name}`, () => {
      const out = play(offset, played);
      expect(steepest(out, 4990, 6200)).toBeLessThan(3 * SLOPE);
      expect(Math.max(...out.slice(4990, 6200).map(Math.abs))).toBeLessThanOrEqual(0.1001);
    });
  }
});

describe('a measure that arrives with the read position on the first frame of its project', () => {
  it('does not change the gain of the sound that is going out, paused', () => {
    const stream = new PreviewStream();
    stream.setNormalization(1, true, 1, true);
    stream.setPlaying(true);
    stream.push(dc(1, 0, 48_000, 0.1, 'append'));
    const out: number[] = [];
    read(stream, 3000, out);
    stream.setPlaying(false);
    read(stream, 2000, out);
    // An edit made while paused starts at the read position; its measure comes, then play.
    stream.push(dc(2, 1000, 40_000, 0.01, 'splice'));
    stream.setNormalization(10, true, 2, true);
    stream.setPlaying(true);
    const from = out.length;
    read(stream, 4000, out);
    expect(Math.max(...out.slice(from))).toBeLessThanOrEqual(0.1001);
  });

  it('does not change the gain of the sound that is going out, playing', () => {
    const stream = new PreviewStream();
    stream.setNormalization(1, true, 1, true);
    stream.setPlaying(true);
    stream.push(dc(1, 0, 48_000, 0.1, 'append'));
    const out: number[] = [];
    read(stream, 3000, out);
    stream.setNormalization(1, true, 2, false);
    stream.push(dc(2, 5120, 40_000, 0.01, 'splice'));
    // The read stops exactly where the edit's sound starts, and the measure comes between reads.
    read(stream, 5120 - 3000, out);
    stream.setNormalization(10, true, 2, true);
    const from = out.length;
    read(stream, 6000, out);
    expect(Math.max(...out.slice(from))).toBeLessThanOrEqual(0.1001);
  });
});

describe('the sound that gives way to the next one', () => {
  it('goes on with the ramp of its gain from where it was when the next one joined', () => {
    // A is 0.1 at gain 1; its measure says 0.1, a ramp of 100 ms down by 20 dB. Half way
    // through, a silent sound crosses in, so what is heard is A at its gain, fading out.
    const stream = new PreviewStream();
    stream.setNormalization(1, true, 1, true);
    stream.setNormalization(1, true, 2, true);
    stream.setPlaying(true);
    stream.push(dc(1, 0, 48_000, 0.1, 'append'));
    const out: number[] = [];
    read(stream, 5000, out);
    stream.setNormalization(0.1, true, 1, true);
    read(stream, 2400, out);
    const join = out.length;
    stream.push(dc(2, join, 20_000, 0, 'splice'));
    read(stream, SEAM_FRAMES + 100, out);
    for (const k of [0, 100, 240, 400]) {
      const u = (k + 0.5) / SEAM_FRAMES;
      const expected = 0.1 * 0.1 ** ((2400 + k) / 4800) * (1 - u);
      expect(out[join + k], `frame ${k}`).toBeCloseTo(expected, 3);
    }
  });
});

describe('a burst of edits a few frames apart', () => {
  it('never plays louder than a project is made for, though gains are forgotten', () => {
    const stream = new PreviewStream();
    stream.setNormalization(1, true, 1, true);
    stream.setPlaying(true);
    stream.push(dc(1, 0, 48_000, 0.1, 'append'));
    const out: number[] = [];
    read(stream, 3000, out);
    // Forty edits, ten frames apart; every other project is 20 dB quieter in its raw sound.
    for (let mix = 2; mix < 42; mix++) {
      const gain = mix % 2 === 0 ? 1 : 10;
      stream.setNormalization(gain, true, mix, true);
      stream.push(dc(mix, 4000 + (mix - 2) * 10, 20_000, 0.1 / gain, 'splice'));
    }
    read(stream, 12_000, out);
    expect(out.every((v) => Number.isFinite(v))).toBe(true);
    expect(Math.max(...out.map(Math.abs))).toBeLessThanOrEqual(0.1001);
  });
});

describe('randomized edits placed on purpose', () => {
  /** A seeded sequence of reads and edits that start at the read position, inside or next to the last crossing. */
  function run(seed: number): { steepest: number; peak: number } {
    let a = seed >>> 0;
    const random = (): number => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const int = (lo: number, hi: number): number => lo + Math.floor(random() * (hi - lo + 1));
    const stream = new PreviewStream();
    const raw = new Map<number, number>();
    const add = (): number => {
      const id = raw.size + 1;
      const gain = 10 ** (-1 + 2 * random());
      raw.set(id, (random() < 0.5 ? 0.1 : -0.1) / gain);
      stream.setNormalization(gain, true, id, true);
      return id;
    };
    stream.setPlaying(true);
    const first = add();
    stream.push(dc(first, 0, 60_000, raw.get(first)!, 'append'));
    const out: number[] = [];
    let video = 0;
    let last: number | null = null;
    for (let i = 0; i < int(30, 60); i++) {
      const step = int(1, 900);
      read(stream, step, out);
      video += step;
      // The video at the read position is the stream's own count here: one run, from 0.
      const where = last !== null && random() < 0.6 ? last + int(-100, 600) : video - int(0, 200);
      const start = Math.max(video, where);
      const id = add();
      stream.push(dc(id, start, 4000, raw.get(id)!, 'splice'));
      last = start;
    }
    read(stream, 3000, out);
    let steep = 0;
    // From the first edit on; every crossing is the full 480 frames, and up to three overlap.
    for (let i = 2; i < out.length; i++) {
      steep = Math.max(steep, Math.abs(out[i]! - out[i - 1]!));
    }
    return { steepest: steep, peak: Math.max(...out.map(Math.abs)) };
  }

  it('moves no faster than overlapping crossings do, and is never over 0.1', () => {
    for (let seed = 1; seed <= 80; seed++) {
      const r = run(seed);
      expect(r.peak, `seed ${seed}`).toBeLessThanOrEqual(0.1001);
      expect(r.steepest, `seed ${seed}`).toBeLessThan(4 * SLOPE);
    }
  });
});

describe('a project whose mix id comes back', () => {
  /** A is 0.1, B splices in at 5000 (a layer), then A again over B's crossing, as a short splice in the ring. */
  function again(at: number, frames: number, finish: 'truncate' | 'overflow'): number {
    const stream = new PreviewStream();
    const projects = finish === 'overflow' ? 2 : 3;
    for (let mix = 1; mix <= projects; mix++) stream.setNormalization(1, true, mix, true);
    stream.setPlaying(true);
    stream.push(dc(1, 0, 48_000, 0.1, 'append'));
    const out: number[] = [];
    read(stream, 1000, out);
    stream.push(dc(2, 5000, finish === 'overflow' ? 1000 : 20_000, 0.1, 'splice'));
    stream.push(dc(1, 5000 + at, frames, 0.1, 'splice'));
    if (finish === 'truncate') {
      stream.push(dc(3, 4900, 20_000, 0.1, 'splice'));
    } else {
      stream.push(dc(1, 5000 + at + frames, 40_000, 0.1, 'append'));
      // Enough edits after it to use up the pool of crossings, so that B's is taken back.
      for (let e = 0; e < 32; e++) {
        stream.setNormalization(1, true, e + 3, true);
        stream.push(dc(e + 3, 7000 + e * 500, 40_000, 0.1, 'splice'));
      }
    }
    read(stream, 6000, out);
    return Math.max(...out.map(Math.abs));
  }

  /** Places of A's short splice inside B's crossing: fixed ones that overshoot without the fix, then seeded ones. */
  const places: Array<[number, number]> = [
    [100, 50],
    [300, 100],
    [470, 10],
  ];
  let state = 12_345;
  const next = (low: number, high: number): number => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return low + (state % (high - low + 1));
  };
  for (let i = 0; i < 40; i++) {
    const at = next(0, 470);
    places.push([at, next(5, Math.min(120, 480 - at))]);
  }

  for (const finish of ['truncate', 'overflow'] as const) {
    it(`never plays louder than it is made for when the earlier crossing is taken back (${finish})`, () => {
      for (const [at, frames] of places) {
        expect(again(at, frames, finish), `at ${at}, ${frames} frames`).toBeLessThanOrEqual(0.1001);
      }
    });
  }
});
