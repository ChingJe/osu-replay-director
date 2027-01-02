import { describe, expect, it } from 'vitest';
import { CaptureRing } from '../src/audio/capture/capture-ring.ts';
import {
  blockLevels,
  findBursts,
  gainRuns,
  summaryText,
} from '../src/audio/capture/capture-summary.ts';
import { encodeFloatWav } from '../src/audio/capture/capture-wav.ts';

/** `blocks` blocks of the RMS `level`. */
const steady = (blocks: number, level: number): number[] =>
  Array.from({ length: blocks }, () => level);

describe('findBursts', () => {
  it('finds nothing in a steady sound', () => {
    expect(findBursts(steady(500, 0.03))).toEqual([]);
  });

  it('finds a run of blocks 6 dB above the surrounding sound and says where and how loud', () => {
    const rms = steady(500, 0.03);
    for (let k = 250; k < 262; k++) rms[k] = 0.03 * 4.4; // +12.9 dB
    const bursts = findBursts(rms);
    expect(bursts).toHaveLength(1);
    expect(bursts[0]!.block).toBe(250);
    expect(bursts[0]!.blocks).toBe(12);
    expect(bursts[0]!.median).toBeCloseTo(0.03, 6);
    expect(bursts[0]!.excessDb).toBeCloseTo(20 * Math.log10(4.4), 3);
  });

  it('ignores a rise of less than 6 dB', () => {
    const rms = steady(500, 0.03);
    rms[100] = 0.03 * 1.9;
    expect(findBursts(rms)).toEqual([]);
  });

  it('separates two runs and judges against the surrounding 2 s only', () => {
    const rms = steady(1000, 0.01);
    for (let k = 0; k < 400; k++) rms[k] = 0.2; // a loud passage: not a burst in itself
    rms[100] = 0.9;
    rms[700] = 0.1;
    const bursts = findBursts(rms);
    expect(bursts.map((burst) => burst.block)).toEqual([100, 700]);
  });

  it('judges sound over silence against -80 dBFS, not against nothing', () => {
    const rms = steady(300, 0);
    expect(findBursts(rms)).toEqual([]);
    rms[150] = 0.001;
    expect(findBursts(rms)).toHaveLength(1);
  });
});

describe('blockLevels', () => {
  it('gives the RMS and the peak of both channels per 10 ms', () => {
    const left = new Float32Array(960);
    const right = new Float32Array(960);
    left.fill(0.5, 0, 480);
    right[500] = -1;
    const { rms, peak } = blockLevels(left, right, 48_000);
    expect(rms).toHaveLength(2);
    expect(rms[0]).toBeCloseTo(Math.sqrt((0.25 * 480) / 960), 6);
    expect(peak).toEqual([0.5, 1]);
  });
});

describe('summaryText', () => {
  it('lists the bursts of every tap with their time and level', () => {
    const rms = steady(300, 0.03);
    rms[100] = 0.3;
    const text = summaryText([
      {
        name: 'one',
        sampleRate: 48_000,
        startTime: 10,
        startFrame: 480_000,
        gaps: 2,
        rms,
        peak: rms,
      },
      {
        name: 'two',
        sampleRate: 44_100,
        startTime: 0,
        startFrame: 0,
        gaps: 0,
        rms: steady(100, 0.1),
        peak: steady(100, 0.1),
      },
    ]);
    expect(text).toContain('one: 3.00 s at 48000 Hz');
    expect(text).toContain('1 burst(s), 2 gap(s)');
    expect(text).toContain('at 11.00 s, 10 ms: RMS -10.5 dBFS, median -30.5 dBFS, +20.0 dB');
    expect(text).toContain('two: 1.00 s at 44100 Hz');
    expect(text).toContain('0 burst(s), 0 gap(s)');
  });
});

describe('applied gain', () => {
  it('joins the blocks of a ramp into one run and separates ramps', () => {
    const ramp = (frame: number, from: number, to: number): [number, number][] =>
      Array.from({ length: 4 }, (_, k) => [frame + k * 128, from + ((to - from) * (k + 1)) / 4]);
    const runs = gainRuns([[0, 2], ...ramp(10_000, 2, 1), ...ramp(90_000, 1, 0.5)]);
    expect(runs).toHaveLength(2);
    expect(runs[1]).toMatchObject({ frame: 90_000, from: 1, to: 0.5, frames: 384 });
  });

  it('lists the gain at the start and each change in the summary', () => {
    const text = summaryText([
      {
        name: 'preview-worklet',
        sampleRate: 48_000,
        startTime: 5,
        startFrame: 240_000,
        gaps: 0,
        rms: steady(100, 0.1),
        peak: steady(100, 0.1),
        gains: [
          [240_000, 4],
          [250_000, 0.5],
        ],
      },
    ]);
    expect(text).toContain('applied gain: 4.0000 at the start, 1 change(s)');
    expect(text).toContain('at 5.208 s, 0 ms: gain 4.0000 -> 0.5000 (-18.1 dB)');
  });
});

describe('a gain change at a join', () => {
  it('is marked as one in the summary, so that it does not read as a step', () => {
    const runs = gainRuns([
      [0, 4],
      [10_000, 0.5, 1],
    ]);
    expect(runs[0]).toMatchObject({ crossing: true });
    expect(
      gainRuns([
        [0, 4],
        [10_000, 0.5],
      ])[0],
    ).toMatchObject({ crossing: false });
    const text = summaryText([
      {
        name: 'preview-worklet',
        sampleRate: 48_000,
        startTime: 0,
        startFrame: 0,
        gaps: 0,
        rms: steady(100, 0.1),
        peak: steady(100, 0.1),
        gains: [
          [0, 4],
          [10_000, 0.5, 1],
        ],
      },
    ]);
    expect(text).toContain('at a join');
  });
});

describe('CaptureRing', () => {
  const block = (first: number, length: number): Float32Array =>
    Float32Array.from({ length }, (_, k) => first + k);

  it('keeps the newest frames in order with the frame of the first', () => {
    const ring = new CaptureRing(10);
    expect(ring.snapshot()).toBeNull();
    for (let at = 0; at < 30; at += 4)
      ring.push(
        100 + at,
        block(at, 4),
        block(at, 4).map((v) => -v),
      );
    const kept = ring.snapshot()!;
    // Frames 100..131 were pushed (values 0..31); the last ten are kept.
    expect(kept.startFrame).toBe(122);
    expect([...kept.left]).toEqual([22, 23, 24, 25, 26, 27, 28, 29, 30, 31]);
    expect(kept.right[0]).toBe(-22);
  });

  it('fills a hole with silence and notes it', () => {
    const ring = new CaptureRing(100);
    ring.push(0, block(1, 4), block(1, 4));
    ring.push(10, block(1, 4), block(1, 4));
    const kept = ring.snapshot()!;
    expect(kept.left).toHaveLength(14);
    expect([...kept.left.slice(4, 10)]).toEqual([0, 0, 0, 0, 0, 0]);
    expect(kept.gaps).toEqual([{ frame: 10, frames: 6 }]);
  });

  it('puts no silence in a sound that goes on while a frame is told twice', () => {
    const ring = new CaptureRing(100);
    const told = [0, 4, 4, 12, 16];
    for (const [k, frame] of told.entries()) {
      ring.push(frame, block(1 + 4 * k, 4), block(1 + 4 * k, 4));
    }
    ring.push(24, block(21, 4), block(21, 4));
    const kept = ring.snapshot()!;
    expect([...kept.left]).toEqual([...block(1, 20), 0, 0, 0, 0, ...block(21, 4)]);
    expect(kept.startFrame).toBe(0);
    expect(kept.gaps.map(({ frames }) => frames)).toEqual([-4, 4, 4]);
  });
});

describe('encodeFloatWav', () => {
  it('makes a 32-bit float stereo file of the given rate and length', () => {
    const wav = encodeFloatWav(Float32Array.of(0.5, -0.25), Float32Array.of(1, 0), 44_100);
    const view = new DataView(wav.buffer);
    expect(String.fromCharCode(...wav.subarray(0, 4))).toBe('RIFF');
    expect(view.getUint16(20, true)).toBe(3);
    expect(view.getUint16(22, true)).toBe(2);
    expect(view.getUint32(24, true)).toBe(44_100);
    expect(view.getUint32(40, true)).toBe(16);
    expect(view.getFloat32(44, true)).toBe(0.5);
    expect(view.getFloat32(48, true)).toBe(1);
    expect(view.getFloat32(52, true)).toBe(-0.25);
  });
});
