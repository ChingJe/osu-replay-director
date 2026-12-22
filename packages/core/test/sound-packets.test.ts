/**
 * Where the packets of a sound start on its track, from their own lengths and the times a file
 * gives them, and how long the packets of the codecs are.
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { FFMPEG, describeWithFfmpeg } from '../../../test-support/ffmpeg.ts';
import { flacHeaderSamples } from '../src/media/flac.ts';
import { buildMediaIndex } from '../src/media/index-file/build.ts';
import { headerLength, parseHeader } from '../src/media/index-file/file.ts';
import { parseAudioConfig } from '../src/media/sound-codecs.ts';
import { constantSamples, placePackets } from '../src/media/sound-packets.ts';

const RATE = 48_000;
const MS = RATE / 1000;
const PACKET = 1024;

/** The starts of packets of `PACKET` samples that play at `times` (samples), on a clock of steps of `tick` samples. */
function startsOf(times: readonly number[], tick = 1): number[] {
  const samples = new Uint32Array(times.length).fill(PACKET);
  return [...placePackets({ times, samples, lastSamples: 0, sampleRate: RATE, tick }).starts];
}

/** The starts of `count` packets one after the other from `start` on. */
const follow = (start: number, count: number): number[] =>
  Array.from({ length: count }, (_, i) => start + i * PACKET);

describe('where the packets of a sound start', () => {
  it('is where the one before ends, from whatever time the first one has', () => {
    expect(startsOf([700, 1724, 2748, 3772])).toEqual([0, 1024, 2048, 3072]);
    expect(startsOf([])).toEqual([]);
  });

  it('is counted, not taken from times that are rounded or shake a little', () => {
    // Milliseconds: 0, 21, 43, 64, 85.
    expect(
      startsOf(
        [0, 21, 43, 64, 85].map((ms) => ms * MS),
        MS,
      ),
    ).toEqual([0, 1024, 2048, 3072, 4096]);
    expect(startsOf([0, 1324, 1748, 3472, 4096])).toEqual([0, 1024, 2048, 3072, 4096]);
  });

  it('is the time of the file after a hole, a lost packet among them', () => {
    const after = (hole: number): number[] => [0, 1024, ...follow(2048 + hole, 3)];
    expect(startsOf(after(5000))).toEqual(after(5000));
    expect(startsOf(after(1024))).toEqual(after(1024));
    // The same on a clock of milliseconds.
    expect(
      startsOf(
        [0, 21, 64, 85, 107].map((ms) => ms * MS),
        MS,
      ),
    ).toEqual([0, 1024, 3072, 4096, 5120]);
  });

  it('is the time of the file once small gaps have added up to more than it allows', () => {
    // Every packet is 100 samples late on the one before it: never more than 10 ms off.
    const times = Array.from({ length: 200 }, (_, i) => i * (PACKET + 100));
    const starts = startsOf(times);
    const off = starts.map((start, i) => times[i]! - start);
    expect(Math.max(...off)).toBeLessThanOrEqual(480 + 1);
    expect(Math.min(...off)).toBeGreaterThanOrEqual(0);
    // Most packets still follow the one before them, without a break.
    const breaks = starts.filter((start, i) => i > 0 && start !== starts[i - 1]! + PACKET);
    expect(breaks.length).toBeLessThan(50);
  });

  it('is before the end of the packet before when the two overlap, never before its start', () => {
    const overlapping = [...follow(0, 3), ...follow(2448, 3)];
    expect(startsOf(overlapping)).toEqual(overlapping);
    // A clip that starts 3000 samples before the end of the one before it: that is cut off there.
    const cutAt = (at: number, count: number): number[] =>
      follow(0, count).map((start) => Math.min(start, at));
    expect(startsOf([...follow(0, 5), ...follow(2120, 6)])).toEqual([
      ...cutAt(2120, 5),
      ...follow(2120, 6),
    ]);
    // The same when a muxer put off its first two packets so that the times rise.
    expect(startsOf([...follow(0, 5), 4097, 4098, ...follow(4168, 4)])).toEqual([
      ...cutAt(4168, 7),
      ...follow(4168, 4),
    ]);
  });

  it('goes on from the packet before when packets share a time or the times run back', () => {
    const shared = [0, 0, 0, 3072, 3072, 5120];
    expect(startsOf(shared)).toEqual(follow(0, 6));
    // A stream that began again, and a hole after it.
    const again = [...follow(90_000, 3), ...follow(0, 4), ...follow(9096, 3)];
    expect(startsOf(again)).toEqual([...follow(0, 7), ...follow(7168 + 5000, 3)]);
  });

  it('is told by the times alone when the packets do not say how long they are', () => {
    const placed = placePackets({
      times: [0, 960, 1080, 3960],
      samples: null,
      lastSamples: 0,
      sampleRate: RATE,
      tick: 1,
    });
    expect([...placed.starts]).toEqual([0, 960, 1080, 3960]);
    expect([...placed.samples]).toEqual([960, 120, 2880, 2880]);
  });
});

describe('how long the packets of a codec are', () => {
  it('is 1024 samples for AAC, or 960 when its configuration says so', () => {
    // LC, 48 kHz, stereo; the same with the frame length flag.
    expect(constantSamples('aac', Uint8Array.of(0x11, 0x90), RATE)).toBe(1024);
    expect(constantSamples('aac', Uint8Array.of(0x11, 0x94), RATE)).toBe(960);
    expect(constantSamples('aac', null, RATE)).toBe(1024);
    expect(parseAudioConfig(Uint8Array.of(0x11, 0x94))).toMatchObject({
      objectType: 2,
      frameSamples: 960,
      signalsSbr: false,
    });
  });

  it('is in the header of a FLAC frame', () => {
    /** A frame header with the block size bits `bits`, the number `number` (its UTF-8 bytes) and what follows. */
    const header = (bits: number, number: number[], ...rest: number[]): Uint8Array =>
      Uint8Array.of(0xff, 0xf8, (bits << 4) | 0x0a, 0x18, ...number, ...rest, 0, 0);
    expect(flacHeaderSamples(header(1, [5]))).toBe(192);
    expect([2, 5, 8, 12, 15].map((bits) => flacHeaderSamples(header(bits, [5])))).toEqual([
      576, 4608, 256, 4096, 32768,
    ]);
    // The size follows the number, however many bytes that takes.
    expect(flacHeaderSamples(header(6, [5], 99))).toBe(100);
    expect(flacHeaderSamples(header(7, [0xc2, 0x80], 0x09, 0x5f))).toBe(2400);
    expect(flacHeaderSamples(header(7, [0xe1, 0x80, 0x80], 0x09, 0x5f))).toBe(2400);
    expect(flacHeaderSamples(Uint8Array.of(0x55, 0x55, 0x55, 0x55, 0x55, 0x55))).toBeNull();
    expect(flacHeaderSamples(Uint8Array.of(0xff))).toBeNull();
  });
});

describeWithFfmpeg('a FLAC sound made by an encoder', () => {
  it('is as long as what was encoded, though its last frame is shorter than the others', () => {
    const folder = mkdtempSync(path.join(os.tmpdir(), 'ord-flac-'));
    try {
      const file = path.join(folder, 'noise.mka');
      const samples = 12 * RATE + 1234;
      const made = spawnSync(
        FFMPEG,
        [
          ...['-v', 'error', '-y', '-f', 'lavfi', '-i', `anoisesrc=r=${RATE}:d=13:a=0.1:s=3`],
          ...['-af', `atrim=end_sample=${samples}`, '-c:a', 'flac', file],
        ],
        { windowsHide: true },
      );
      expect(made.stderr.toString()).toBe('');
      const bytes = new Uint8Array(readFileSync(file));
      const parts = buildMediaIndex(
        { length: bytes.length, read: (at, count) => bytes.subarray(at, at + count) },
        'a'.repeat(64),
      );
      expect(headerLength(parts[0]!)).toBe(parts[1]!.length);
      expect(parseHeader(parts[1]!).sounds[0]!.outputFrames).toBe(samples);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});
