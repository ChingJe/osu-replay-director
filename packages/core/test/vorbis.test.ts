import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { FFMPEG, FFPROBE, describeWithFfmpeg } from '../../../test-support/ffmpeg.ts';
import { buildMediaIndex } from '../src/media/index-file/build.ts';
import { headerLength, parseHeader } from '../src/media/index-file/file.ts';
import { readVorbisLayout, vorbisPacketSamples } from '../src/media/vorbis.ts';
import { vorbisConfig as config } from '../../../test-support/vorbis-headers.ts';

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

  it('is nothing for a rate of 0, which the headers may not give, or one past those taken', () => {
    const at = (rate: number) => readVorbisLayout(config({ channels: 2, modes: [false], rate }));
    expect(at(0)).toBeNull();
    expect(at(999)).toBeNull();
    expect(at(0xffff_ffff)).toBeNull();
    expect(at(768_001)).toBeNull();
    expect(at(1000)?.sampleRate).toBe(1000);
    expect(at(768_000)?.sampleRate).toBe(768_000);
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
    const samples = vorbisPacketSamples(layout, modes.length, (i) => modes[i]! << 1);
    // 64 + 512, 512 + 512, 512 + 64, 64 + 64.
    expect([...samples]).toEqual([0, 576, 1024, 576, 128]);
  });

  it('read as many mode bits as the modes need', () => {
    const layout = readVorbisLayout(
      config({ channels: 1, modes: [false, true, false, true, false] }),
    )!;
    // Five modes: three bits. Modes 4 3 then 1: blocks short, long, long.
    const bytes = [4 << 1, 3 << 1, 1 << 1];
    const samples = vorbisPacketSamples(layout, 3, (i) => bytes[i]!);
    expect([...samples]).toEqual([0, 64 + 512, 512 + 512]);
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
