import { describe, expect, it } from 'vitest';
import { makeFragmentedMp4 } from '../../../test-support/videos.ts';
import type { FragmentedMp4Options, Mp4Sample } from '../../../test-support/videos.ts';
import { readVideo } from '../src/media/probe.ts';
import { VideoReader } from '../src/media/reader.ts';
import { readMp4 } from '../src/media/mp4/read.ts';
import { VideoProblem } from '../src/media/video-info.ts';

const samples = (count: number, key = (i: number) => i % 4 === 0): Mp4Sample[] =>
  Array.from({ length: count }, (_, index) => ({
    size: 10 + index,
    duration: 40,
    key: key(index),
  }));

const read = (options: FragmentedMp4Options) =>
  readMp4(new VideoReader(makeFragmentedMp4(options)), true);

describe('fragmented MP4', () => {
  it('reads the samples of every fragment: where they are, when, and whether they are key frames', () => {
    const options = { samples: samples(10), perFragment: 4, sampleFlags: true } as const;
    const file = makeFragmentedMp4(options);
    const track = readMp4(new VideoReader(file), true);
    expect(track.sizes.length).toBe(10);
    expect([...track.sizes]).toEqual(Array.from({ length: 10 }, (_, i) => 10 + i));
    expect([...track.times]).toEqual(Array.from({ length: 10 }, (_, i) => i * 40_000));
    expect([...track.keys]).toEqual([1, 0, 0, 0, 1, 0, 0, 0, 1, 0]);
    expect(track.durationUs).toBe(400_000);
    for (let i = 0; i < 10; i++) {
      const bytes = file.subarray(track.offsets[i]!, track.offsets[i]! + track.sizes[i]!);
      expect(bytes.length).toBe(10 + i);
      expect(bytes.subarray(5).every((byte) => byte === i)).toBe(true);
    }
  });

  it('takes durations and sizes from tfhd and trex when the trun leaves them out', () => {
    const uniform = Array.from({ length: 6 }, (_, i) => ({ size: 12, duration: 33, key: i === 0 }));
    const track = read({ samples: uniform, perFragment: 3, defaults: true });
    expect([...track.sizes]).toEqual([12, 12, 12, 12, 12, 12]);
    expect([...track.times]).toEqual([0, 33_000, 66_000, 99_000, 132_000, 165_000]);
    expect(track.durationUs).toBe(198_000);
  });

  it('takes the flags of the first sample, then the default flags', () => {
    const track = read({ samples: samples(8), perFragment: 4, firstSampleFlags: true });
    expect([...track.keys]).toEqual([1, 0, 0, 0, 1, 0, 0, 0]);
  });

  it('continues from the last sample when a fragment has no decode time', () => {
    const track = read({ samples: samples(8), decodeTimes: false });
    expect([...track.times]).toEqual(Array.from({ length: 8 }, (_, i) => i * 40_000));
  });

  it('finds the video samples among those of other tracks, whatever the base of the offsets is', () => {
    for (const baseIsMoof of [true, false]) {
      const options = { samples: samples(8), sound: true, baseIsMoof, sampleFlags: false } as const;
      const file = makeFragmentedMp4(options);
      const track = readMp4(new VideoReader(file), true);
      expect(track.sizes.length).toBe(8);
      for (let i = 0; i < 8; i++) {
        const at = track.offsets[i]!;
        expect(file.subarray(at + 5, at + track.sizes[i]!).every((byte) => byte === i)).toBe(true);
      }
    }
  });

  it('applies composition offsets, which may be negative', () => {
    const reordered: Mp4Sample[] = [
      { size: 5, duration: 40, offset: 40, key: true },
      { size: 5, duration: 40, offset: 80, key: false },
      { size: 5, duration: 40, offset: -40, key: false },
      { size: 5, duration: 40, offset: 0, key: false },
    ];
    const track = read({ samples: reordered, perFragment: 4 });
    expect([...track.times]).toEqual([40_000, 120_000, 40_000, 120_000]);
  });

  it('keeps the samples that are wholly in a file that was cut short', () => {
    const full = samples(10);
    const file = makeFragmentedMp4({ samples: full, perFragment: 4 });
    // In the last fragment (two samples of 18 and 19 bytes): the sample cut goes.
    const lastCut = readMp4(new VideoReader(file.subarray(0, file.length - 5)), true);
    expect(lastCut.sizes.length).toBe(9);
    const cut = file.subarray(0, file.length - 19 - 5);
    const track = readMp4(new VideoReader(cut), true);
    expect(track.sizes.length).toBe(8);
    expect(track.durationUs).toBe(320_000);
    // In the middle of the last moof: that fragment goes.
    const inMoof = file.subarray(0, file.length - (8 + 18 + 19) - 10);
    expect(readMp4(new VideoReader(inMoof), true).sizes.length).toBe(8);
    // The application's own video elements refuse fragmented files.
    expect(() => readVideo(file)).toThrow(/Fragmented MP4 files are not supported/);
    expect(() => readMp4(new VideoReader(file))).toThrow(/Fragmented MP4 files are not supported/);
  });

  it('refuses a trun box that claims countless samples quickly', () => {
    const file = makeFragmentedMp4({ samples: samples(4), defaults: true });
    const huge = file.slice();
    const view = new DataView(huge.buffer);
    // The sample count of the first trun: the box type, then version and flags, then the count.
    const at = [...huge.keys()].find(
      (i) => String.fromCharCode(...huge.subarray(i, i + 4)) === 'trun',
    )!;
    view.setUint32(at + 8, 0xffffffff);
    const started = performance.now();
    expect(() => readMp4(new VideoReader(huge), true)).toThrow(VideoProblem);
    expect(performance.now() - started).toBeLessThan(5_000);
  });

  it('never throws but a refusal on cut or garbled files', () => {
    const file = makeFragmentedMp4({ samples: samples(6), perFragment: 3, sound: true });
    const attempt = (bytes: Uint8Array) => {
      try {
        readMp4(new VideoReader(bytes), true);
      } catch (error) {
        if (!(error instanceof VideoProblem)) throw error;
      }
    };
    for (let length = 0; length < file.length; length++) attempt(file.subarray(0, length));
    let seed = 11;
    for (let round = 0; round < 300; round++) {
      const garbled = file.slice();
      for (let k = 0; k < 4; k++) {
        seed = (seed * 1103515245 + 12345) >>> 0;
        garbled[seed % garbled.length] = seed >>> 24;
      }
      attempt(garbled);
    }
  });
});
