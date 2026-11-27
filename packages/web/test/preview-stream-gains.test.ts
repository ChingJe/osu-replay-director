/**
 * Gains that change between the time a sound is written to the stream and the time it plays:
 * a measure that arrives late, a sound that joins before another, a pause between the two, a
 * seek that brings a much louder mix, a burst of edits, and gains that are not numbers. The
 * sounds are tones (left a cosine, right a sine, a whole number of kilohertz apiece) made so
 * that every project is at -23 dB at its own gain, so a millisecond of one project is exactly at
 * that level, a crossing of two dips by at most 3 dB, and nothing is ever louder.
 */
import { describe, expect, it } from 'vitest';
import { PreviewStream, SEAM_FRAMES } from '../src/studio/preview/preview-stream.ts';
import type { JoinMode } from '../src/studio/preview/preview-stream.ts';

const MS = 48;
const AMP = 0.1;
const SETTLED = 10 * Math.log10((AMP * AMP) / 2);

/** A stream with tones for projects whose true gains are `gains`, and what it played, in 1 ms levels. */
class Bench {
  readonly stream = new PreviewStream();
  private readonly out: number[] = [];
  private readonly left = new Float32Array(128);
  private readonly right = new Float32Array(128);

  private readonly gains: Record<number, number>;

  constructor(gains: Record<number, number>) {
    this.gains = gains;
  }

  /** Tells the stream the gain of `mix`: its true gain, or `told`, as a measure or as a guess. */
  tell(mix: number, measured = true, told = this.gains[mix]!): void {
    this.stream.setNormalization(told, true, mix, measured);
  }

  push(mix: number, video: number, mode: JoinMode, frames = 48_000): void {
    const left = new Float32Array(frames);
    const right = new Float32Array(frames);
    const amplitude = AMP / this.gains[mix]!;
    const w = (2 * Math.PI * (mix + 1)) / MS;
    for (let i = 0; i < frames; i++) {
      left[i] = amplitude * Math.cos(w * ((video + i) % 48_000));
      right[i] = amplitude * Math.sin(w * ((video + i) % 48_000));
    }
    this.stream.push({ gen: mode === 'seek' ? mix : 1, mix, video, left, right, mode });
  }

  /** Plays `frames` frames and keeps the energy of each. */
  read(frames: number): void {
    for (let done = 0; done < frames;) {
      const n = Math.min(128, frames - done);
      this.stream.read(this.left, this.right, n);
      for (let i = 0; i < n; i++) this.out.push((this.left[i]! ** 2 + this.right[i]! ** 2) / 2);
      done += n;
    }
  }

  /** The 1 ms levels (dB) from frame `from` of what was played, over `frames` frames. */
  levels(from: number, frames: number): number[] {
    const levels: number[] = [];
    for (let o = from; o + MS <= from + frames && o + MS <= this.out.length; o += MS) {
      let e = 0;
      for (let k = 0; k < MS; k++) e += this.out[o + k]!;
      levels.push(10 * Math.log10(e / MS + 1e-15));
    }
    return levels;
  }

  get played(): number {
    return this.out.length;
  }
}

const high = 4;
const low = high / 10 ** (18 / 20);
const steps = (levels: number[]): number =>
  levels.slice(1).reduce((m, v, i) => Math.max(m, Math.abs(v - levels[i]!)), 0);

describe('a gain that is not what it was when the sound was written', () => {
  for (const [name, from, to] of [
    ['a louder mix', high, low],
    ['a quieter mix', low, high],
  ] as const) {
    it(`${name}: a measure that comes after the edit is written and before it plays`, () => {
      const bench = new Bench({ 1: from, 2: to, 3: from });
      bench.tell(1);
      bench.stream.setPlaying(true);
      bench.push(1, 0, 'append');
      bench.read(5000);
      // The edit's guess is 12 dB under its gain; a later edit is written before it plays; then the measure.
      bench.tell(2, false, to / 4);
      bench.push(2, 10_000, 'splice', 6000);
      bench.tell(3);
      bench.push(3, 14_000, 'splice', 4096);
      bench.tell(2);
      bench.read(12_000);
      const levels = bench.levels(9_000, 8_000);
      expect(Math.max(...levels)).toBeLessThan(SETTLED + 1);
      // A crossing of two tones dips by 3 dB, not by 12.
      expect(Math.min(...levels)).toBeGreaterThan(SETTLED - 4);
      expect(steps(levels)).toBeLessThan(4);
    });

    it(`${name}: an edit written before another joins first, and the gain it leaves is the old sound's`, () => {
      // Mix 2 is written first and plays first; mix 3 is written later and its crossing starts
      // after mix 2's has played; mix 4 is written last and cuts into mix 3's. What mix 3
      // crosses out of is mix 2, not the sound that was heard when mix 3 was written.
      const bench = new Bench({ 1: from, 2: to, 3: from, 4: from });
      for (const mix of [1, 2, 3, 4]) bench.tell(mix);
      bench.stream.setPlaying(true);
      bench.push(1, 0, 'append');
      bench.read(5000);
      bench.push(2, 8_000, 'splice', 20_000);
      bench.push(3, 12_000, 'splice', 20_000);
      bench.push(4, 12_150, 'splice', 20_000);
      bench.read(12_000);
      const levels = bench.levels(7_500, 5_500);
      expect(Math.max(...levels)).toBeLessThan(SETTLED + 1);
      // Three sounds cross at once here, so the dip is deeper than two sounds' 3 dB.
      expect(Math.min(...levels)).toBeGreaterThan(SETTLED - 7);
      expect(steps(levels)).toBeLessThan(4);
    });

    it(`${name}: edits written while paused, with a guess that is taken as told then, and played afterwards`, () => {
      const bench = new Bench({ 1: from, 2: to, 3: to });
      bench.tell(1);
      bench.stream.setPlaying(true);
      bench.push(1, 0, 'append');
      bench.read(4000);
      bench.stream.setPlaying(false);
      bench.read(1000);
      // Paused, a guess at the gain of the project is the gain it plays at; played, it is held down.
      bench.tell(2, false, Math.min(to, 1));
      bench.push(2, 9_000, 'splice', 20_000);
      bench.tell(3, false, Math.min(to, 1));
      bench.push(3, 9_200, 'splice', 20_000);
      bench.stream.setPlaying(true);
      bench.read(6_000);
      bench.tell(2);
      bench.tell(3);
      bench.read(20_000);
      // From after the ramp that brings the sound back from the pause.
      const levels = bench.levels(
        5_000 + SEAM_FRAMES + MS,
        bench.played - 5_000 - SEAM_FRAMES - MS,
      );
      expect(Math.max(...levels)).toBeLessThan(SETTLED + 1);
      // A guess may leave the sound quieter for a while, but it comes up smoothly, never by a jump.
      const rising = levels.slice(1).reduce((m, v, i) => Math.max(m, v - levels[i]!), 0);
      expect(rising).toBeLessThan(3);
    });

    it(`${name}: a seek, also one made while paused, starts at its level within the first 10 ms`, () => {
      for (const paused of [false, true]) {
        const bench = new Bench({ 1: from, 2: to });
        bench.tell(1);
        bench.stream.setPlaying(true);
        bench.push(1, 0, 'append');
        bench.read(6400);
        if (paused) {
          bench.stream.setPlaying(false);
          bench.read(1280);
        }
        bench.tell(2);
        bench.push(2, 100_000, 'seek');
        const start = bench.played;
        bench.stream.setPlaying(true);
        bench.read(3000);
        const levels = bench.levels(start, 3000);
        expect(Math.max(...levels), paused ? 'paused' : 'playing').toBeLessThan(SETTLED + 1);
      }
    });
  }

  it('a sound that cuts in is played at its own gain from its first frame', () => {
    // The splice is wholly in the past, so the stream drops it; the sound that follows is appended.
    const bench = new Bench({ 1: high, 2: low });
    bench.tell(1);
    bench.tell(2);
    bench.stream.setPlaying(true);
    bench.push(1, 0, 'append', 30_000);
    bench.read(20_000);
    bench.push(2, 100, 'splice', 4096);
    bench.push(2, 5_000, 'append', 8000);
    const start = bench.played;
    bench.read(14_000);
    const levels = bench.levels(start, 14_000);
    expect(Math.max(...levels)).toBeLessThan(SETTLED + 1);
  });

  it('a burst of more than the crossings it can hold never plays louder than a project is made for', () => {
    const gains: Record<number, number> = { 1: low };
    for (let mix = 2; mix < 60; mix++) gains[mix] = mix % 2 === 0 ? high : low;
    const bench = new Bench(gains);
    bench.tell(1);
    bench.stream.setPlaying(true);
    bench.push(1, 0, 'append', 48_000);
    bench.read(3000);
    // Fifty-eight edits, 600 frames apart, all written before the first of them plays.
    for (let mix = 2; mix < 60; mix++) {
      bench.tell(mix);
      bench.push(mix, 4000 + (mix - 2) * 600, 'splice', 20_000);
    }
    bench.read(40_000);
    const levels = bench.levels(3000, 38_000);
    expect(Math.max(...levels)).toBeLessThan(SETTLED + 1);
    // The edits that had to be skipped leave the old sound, so nothing falls silent.
    expect(Math.min(...levels)).toBeGreaterThan(SETTLED - 8);
  });

  it('keeps the gain that was just told, even when every older entry is still needed', () => {
    const gains: Record<number, number> = { 1: high };
    for (let mix = 2; mix < 18; mix++) gains[mix] = high;
    gains[18] = low;
    const bench = new Bench(gains);
    bench.tell(1);
    bench.stream.setPlaying(true);
    bench.push(1, 0, 'append');
    bench.read(5000);
    // Sixteen edits are written and wait to play: the stream needs the gain of each of them.
    for (let mix = 2; mix < 18; mix++) {
      bench.tell(mix);
      bench.push(mix, 8_000 + (mix - 2) * 800, 'splice', 30_000);
    }
    // The next gain is told before its sound is written: it is not the one to be forgotten.
    bench.tell(18);
    // (Short, so that no level next to the sound before it is noted that could stand in for the gain.)
    bench.push(18, 8_000 + 16 * 800, 'splice', 1_500);
    bench.read(25_000);
    const levels = bench.levels(8_000 + 16 * 800 + 480, 900);
    expect(Math.max(...levels)).toBeLessThan(SETTLED + 1);
  });

  it('takes a guess above the truth only up to the gain the output is at, with no level to go by', () => {
    // A short edit (under 40 ms) has no level noted next to the sound it replaces. Its guess is
    // 20 times its true gain and 2.5 times the gain heard, so it is held to the gain heard: the
    // sound is 18 dB too loud until the measure comes, and no more than that.
    const bench = new Bench({ 1: high, 2: low });
    bench.tell(1);
    bench.stream.setPlaying(true);
    bench.push(1, 0, 'append');
    bench.read(5000);
    bench.tell(2, false, high * 2.5);
    bench.push(2, 10_000, 'splice', 1_500);
    bench.read(8000);
    const levels = bench.levels(10_480, 900);
    expect(Math.max(...levels)).toBeLessThan(SETTLED + 18 + 1);
    expect(Math.max(...levels)).toBeGreaterThan(SETTLED + 18 - 1);
  });

  it('ignores a gain that is not a positive number', () => {
    const bench = new Bench({ 1: high });
    bench.tell(1);
    bench.stream.setPlaying(true);
    bench.push(1, 0, 'append');
    bench.read(2000);
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, 0, -1]) {
      bench.stream.setNormalization(bad, true, 1, true);
      bench.stream.setNormalization(bad, true, null);
      bench.stream.setNormalization(bad, true, 7, false);
    }
    bench.read(2000);
    const levels = bench.levels(0, bench.played);
    expect(levels.every((v) => Number.isFinite(v))).toBe(true);
    expect(Math.max(...levels)).toBeLessThan(SETTLED + 1);
    expect(Math.min(...levels.slice(10))).toBeGreaterThan(SETTLED - 1);
    expect(SEAM_FRAMES).toBe(480);
  });
});
