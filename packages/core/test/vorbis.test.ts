import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { FFMPEG, FFPROBE, describeWithFfmpeg } from '../../../test-support/ffmpeg.ts';
import { buildMediaIndex } from '../src/media/index-file/build.ts';
import { headerLength, parseHeader } from '../src/media/index-file/file.ts';
import { readVorbisLayout, vorbisPacketStarts } from '../src/media/vorbis.ts';

/** Writes bits least significant first, as Vorbis packs them. */
class BitWriter {
  readonly bits: number[] = [];
  write(value: number, count: number): this {
    for (let i = 0; i < count; i++) this.bits.push(Math.floor(value / 2 ** i) % 2);
    return this;
  }
  bytes(): Uint8Array {
    const out = new Uint8Array(Math.ceil(this.bits.length / 8));
    this.bits.forEach((bit, i) => {
      out[i >> 3]! |= bit << (i & 7);
    });
    return out;
  }
}

const VORBIS = Uint8Array.from('vorbis', (c) => c.charCodeAt(0));
const withPrefix = (type: number, body: Uint8Array): Uint8Array =>
  Uint8Array.from([type, ...VORBIS, ...body]);

function identification(channels: number, rate: number, small: number, large: number): Uint8Array {
  const w = new BitWriter().write(0, 32).write(channels, 8).write(rate, 32);
  w.write(0, 32).write(0, 32).write(0, 32).write(small, 4).write(large, 4).write(1, 8);
  return withPrefix(1, w.bytes());
}

interface SetupOptions {
  channels: number;
  /** Whether each mode uses the long block. */
  modes: boolean[];
  ordered?: boolean;
  lookup?: 0 | 1 | 2;
  coupling?: boolean;
  floorType?: 0 | 1;
  /** The dimensions of the codebook (1 by default). */
  dimensions?: number;
}

/** A setup header with one codebook, one floor, one residue, one mapping and the given modes. */
function setup(options: SetupOptions): Uint8Array {
  const w = new BitWriter();
  w.write(0, 8); // one codebook
  w.write(0x564342, 24)
    .write(options.dimensions ?? 1, 16)
    .write(4, 24);
  if (options.ordered) {
    // Ordered: the first length, then runs of 2, 2 entries.
    w.write(1, 1).write(0, 5);
    w.write(2, 3).write(2, 2);
  } else {
    w.write(0, 1).write(0, 1);
    for (let i = 0; i < 4; i++) w.write(0, 5);
  }
  w.write(options.lookup ?? 0, 4);
  if (options.lookup) {
    // lookup1_values(4 entries, 1 dimension) is 4; lookup2 has 4 * 1 values of 3 bits.
    w.write(0, 32).write(0, 32).write(2, 4).write(0, 1);
    w.write(0, options.lookup === 1 ? 4 * 3 : 4 * 3);
  }
  w.write(0, 6).write(0, 16); // one time domain transform
  w.write(0, 6); // one floor
  if (options.floorType === 0) {
    w.write(0, 16).write(0, 8).write(0, 16).write(0, 16).write(0, 6).write(0, 8).write(1, 4);
    w.write(0, 8 * 2);
  } else {
    w.write(1, 16).write(1, 5).write(0, 4); // one partition of class 0
    w.write(0, 3).write(1, 2).write(0, 8); // class 0: 1 dimension, 1 subclass bit, master book
    w.write(0, 8 * 2); // two subclass books
    w.write(0, 2)
      .write(3, 4)
      .write(0, 3 * 1); // multiplier, range bits 3, one X value
  }
  w.write(0, 6).write(0, 16).write(0, 24).write(0, 24).write(0, 24); // one residue
  w.write(0, 6).write(0, 8).write(0, 3).write(0, 1); // one classification, class book, cascade
  w.write(0, 6).write(0, 16).write(0, 1); // one mapping, one submap
  if (options.coupling) w.write(1, 1).write(0, 8).write(0, 1).write(0, 1);
  else w.write(0, 1);
  w.write(0, 2).write(0, 24); // reserved, submap 0's three numbers
  w.write(options.modes.length - 1, 6);
  for (const long of options.modes)
    w.write(long ? 1 : 0, 1)
      .write(0, 16)
      .write(0, 16)
      .write(0, 8);
  w.write(1, 1);
  return withPrefix(5, w.bytes());
}

/** A `CodecPrivate` of the three headers in Xiph lacing. */
function codecPrivate(...headers: Uint8Array[]): Uint8Array {
  const lace = (size: number): number[] => [...Array(Math.floor(size / 255)).fill(255), size % 255];
  return Uint8Array.from([
    2,
    ...lace(headers[0]!.length),
    ...lace(headers[1]!.length),
    ...headers.flatMap((header) => [...header]),
  ]);
}

const comment = withPrefix(3, new Uint8Array(8));
const config = (options: SetupOptions) =>
  codecPrivate(identification(options.channels, 44100, 8, 11), comment, setup(options));

describe('the layout of a Vorbis stream', () => {
  it('is read from its headers: block sizes, the mode of each block size, channels and rate', () => {
    expect(readVorbisLayout(config({ channels: 2, modes: [false, true] }))).toEqual({
      blocksizes: [256, 2048],
      longModes: [false, true],
      channels: 2,
      sampleRate: 44100,
    });
  });

  it('is read whatever the codebooks, the floor and the mapping hold', () => {
    for (const extra of [
      { ordered: true },
      { lookup: 1 as const },
      { lookup: 2 as const },
      { coupling: true },
      { floorType: 0 as const },
    ]) {
      const layout = readVorbisLayout(
        config({ channels: 2, modes: [true, false, true], ...extra }),
      );
      expect(layout?.longModes, JSON.stringify(extra)).toEqual([true, false, true]);
    }
  });

  it('is nothing for a codebook whose lookup has no dimensions (it would never end)', () => {
    expect(
      readVorbisLayout(config({ channels: 2, modes: [false, true], lookup: 1, dimensions: 0 })),
    ).toBeNull();
  });

  it('is nothing for headers that are not Vorbis, cut, or without the framing bit', () => {
    const good = config({ channels: 2, modes: [false, true] });
    expect(readVorbisLayout(good.subarray(0, good.length - 6))).toBeNull();
    expect(readVorbisLayout(Uint8Array.of(1, 2, 3))).toBeNull();
    const damaged = good.slice();
    damaged[damaged.length - 1] = 0;
    expect(readVorbisLayout(damaged)).toBeNull();
  });
});

describe('the samples of Vorbis packets', () => {
  it('are a quarter of the block before and a quarter of its own, the first giving none', () => {
    const layout = readVorbisLayout(config({ channels: 1, modes: [false, true] }))!;
    // Modes 0 1 1 0 0: blocks 256 2048 2048 256 256; one mode bit.
    const modes = [0, 1, 1, 0, 0];
    const { starts, total } = vorbisPacketStarts(layout, modes.length, (i) => modes[i]! << 1);
    // The samples each gives: 0, 64 + 512, 512 + 512, 512 + 64, 64 + 64.
    expect([...starts]).toEqual([0, 576, 1600, 2176, 2304]);
    expect(total).toBe(2304);
  });

  it('read as many mode bits as the modes need', () => {
    const layout = readVorbisLayout(
      config({ channels: 1, modes: [false, true, false, true, false] }),
    )!;
    // Five modes: three bits. Modes 4 3 then 1: blocks short, long, long.
    const bytes = [4 << 1, 3 << 1, 1 << 1];
    const { total } = vorbisPacketStarts(layout, 3, (i) => bytes[i]!);
    expect(total).toBe(64 + 512 + 512 + 512);
  });
});

describeWithFfmpeg('a Vorbis stream made by an encoder', () => {
  it('has the samples ffmpeg decodes from it', () => {
    const folder = mkdtempSync(path.join(os.tmpdir(), 'ord-vorbis-'));
    try {
      const file = path.join(folder, 'noise.webm');
      const made = spawnSync(
        FFMPEG,
        [
          '-v',
          'error',
          '-y',
          '-f',
          'lavfi',
          '-i',
          'testsrc=size=64x36:rate=10:duration=1',
          '-f',
          'lavfi',
          '-i',
          'anoisesrc=d=7:c=white:r=44100:a=0.3:s=3',
          '-map',
          '0:v',
          '-map',
          '1:a',
          '-c:v',
          'libvpx-vp9',
          '-c:a',
          'libvorbis',
          '-b:a',
          '64k',
          file,
        ],
        { encoding: 'utf8', windowsHide: true },
      );
      expect(made.status, made.stderr).toBe(0);
      const bytes = new Uint8Array(readFileSync(file));
      const parts = buildMediaIndex(
        { length: bytes.length, read: (at, count) => bytes.subarray(at, at + count) },
        'c'.repeat(64),
      );
      const all = Buffer.concat(parts);
      const header = parseHeader(
        new Uint8Array(all.subarray(4, 4 + headerLength(new Uint8Array(all.subarray(0, 4))))),
      );
      const sound = header.sounds[0]!;
      expect(sound.codec).toBe('vorbis');
      const decoded = spawnSync(
        FFMPEG,
        ['-v', 'error', '-i', file, '-vn', '-map', '0:a:0', '-ac', '1', '-f', 'f32le', '-'],
        { maxBuffer: 256 * 1024 * 1024, windowsHide: true },
      );
      expect(decoded.status).toBe(0);
      // The same number of samples, to the few the end of the stream may differ by.
      expect(Math.abs(sound.outputFrames - decoded.stdout.length / 4)).toBeLessThanOrEqual(2048);
      expect(FFPROBE).toBeTruthy();
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});
