import { describe, expect, it } from 'vitest';
import { aacConfig, makeWebm } from '../../../test-support/videos.ts';
import type { WebmFrame } from '../../../test-support/videos.ts';
import { walkCluster } from '../src/media/matroska/clusters.ts';
import type { BlockFrame } from '../src/media/matroska/clusters.ts';
import { ID, element } from '../src/media/matroska/elements.ts';
import { openMatroska } from '../src/media/matroska/open.ts';
import { readMatroska } from '../src/media/matroska/read.ts';
import { describeSound } from '../src/media/matroska/tracks.ts';
import { readVideo } from '../src/media/probe.ts';
import { VideoReader } from '../src/media/reader.ts';
import { VideoProblem } from '../src/media/video-info.ts';

const frames = (count: number, perGop = 4): WebmFrame[] =>
  Array.from({ length: count }, (_, i) => ({ time: i * 40, key: i % perGop === 0, size: 10 + i }));

/** An `avcC` record: High profile, level 3.1. */
const AVCC = Uint8Array.of(1, 100, 0, 31, 0xff, 0xe0, 0);

describe('Matroska: H.264 and sound tracks', () => {
  it('reads H.264 when asked to, and the video elements still refuse it', () => {
    const file = makeWebm({
      codecId: 'V_MPEG4/ISO/AVC',
      codecPrivate: AVCC,
      frames: frames(6),
      docType: 'matroska',
    });
    const track = readMatroska(new VideoReader(file), true);
    expect(track).toMatchObject({ codec: 'h264', codecString: 'avc1.64001f', width: 64 });
    expect(track.description).toEqual(AVCC);
    expect([...track.keys]).toEqual([1, 0, 0, 0, 1, 0]);
    expect(() => readVideo(file)).toThrow(/V_MPEG4\/ISO\/AVC\) is not supported/);
    expect(() => readMatroska(new VideoReader(file))).toThrow(/is not supported/);
    expect(() =>
      readMatroska(
        new VideoReader(makeWebm({ codecId: 'V_MPEG4/ISO/AVC', frames: frames(2) })),
        true,
      ),
    ).toThrow(/H.264 settings are missing/);
  });

  it('describes every sound track: codec, channels, rate, name and language', () => {
    const file = makeWebm({
      frames: frames(2),
      sounds: [
        {
          codecId: 'A_AAC',
          codecPrivate: aacConfig(2, 48000, 2),
          channels: 2,
          sampleRate: 48000,
          name: 'Desktop Audio',
        },
        {
          codecId: 'A_AAC/MPEG4/LC',
          channels: 1,
          sampleRate: 44100,
          name: 'Mic/Aux',
          language: 'eng',
        },
        { codecId: 'A_OPUS', channels: 6 },
        { codecId: 'A_VORBIS' },
        { codecId: 'A_FLAC' },
        { codecId: 'A_MPEG/L3' },
        { codecId: 'A_PCM/INT/LIT', bitDepth: 24 },
        { codecId: 'A_PCM/FLOAT/IEEE', bitDepth: 32 },
        { codecId: 'A_AC3' },
        { codecId: 'A_EAC3' },
        { codecId: 'A_DTS' },
        { codecId: 'A_TRUEHD', name: '日本語' },
        { codecId: 'A_AAC', codecPrivate: aacConfig(5, 48000, 2) },
        { codecId: 'A_OPUS', encrypted: true },
      ],
    });
    const sounds = openMatroska(new VideoReader(file), true)
      .tracks.filter((track) => track.type === 2)
      .map(describeSound);
    expect(sounds.map((sound) => sound.info.codec)).toEqual([
      'aac',
      'aac',
      'opus',
      'vorbis',
      'flac',
      'mp3',
      'pcm',
      'pcm',
      'ac3',
      'eac3',
      'dts',
      'other',
      'aac',
      'opus',
    ]);
    expect(sounds.map((sound) => sound.info.direct)).toEqual([
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      false,
      false,
      false,
      false,
      // HE-AAC is converted.
      false,
      true,
    ]);
    expect(sounds[0]).toMatchObject({
      name: 'Desktop Audio',
      channels: 2,
      sampleRate: 48000,
      info: { name: 'AAC LC' },
    });
    expect(sounds[1]).toMatchObject({
      name: 'Mic/Aux',
      channels: 1,
      sampleRate: 44100,
      language: 'eng',
    });
    expect(sounds[2]?.channels).toBe(6);
    expect(sounds.map((sound) => sound.bitDepth).slice(6, 8)).toEqual([24, 32]);
    expect(sounds[11]).toMatchObject({ name: '日本語', info: { name: 'TRUEHD' } });
    expect(sounds[12]?.info.name).toBe('HE-AAC');
    expect(sounds[13]?.encrypted).toBe(true);
    expect(sounds.map((sound) => sound.number)).toEqual(
      Array.from({ length: 14 }, (_, i) => i + 2),
    );
  });

  it('gives the frames of laced sound blocks, whichever way they are laced', () => {
    const sizes = [5, 7, 300, 2];
    const file = makeWebm({
      frames: frames(4),
      perCluster: 2,
      sounds: [
        {
          codecId: 'A_OPUS',
          defaultDuration: 20_000_000,
          blocks: [
            { time: 0, sizes: [9, 9, 9, 9], lacing: 'fixed' },
            { time: 80, sizes, lacing: 'xiph' },
            { time: 160, sizes, lacing: 'ebml' },
            { time: 240, sizes: [11] },
          ],
        },
      ],
    });
    const reader = new VideoReader(file);
    const found: BlockFrame[] = [];
    const open = openMatroska(reader, true);
    const steps = new Map([[2, 20]]);
    for (let at = open.firstCluster!; at < open.end;) {
      const item = element(reader, at, open.end);
      expect(item.id).toBe(ID.cluster);
      at = walkCluster(reader, item, open.end, { tolerant: false, only: 2, steps }, (f) =>
        found.push(f),
      );
    }
    expect(found.map((frame) => frame.size)).toEqual([9, 9, 9, 9, ...sizes, ...sizes, 11]);
    expect(found.map((frame) => frame.time)).toEqual([
      0, 20, 40, 60, 80, 100, 120, 140, 160, 180, 200, 220, 240,
    ]);
    expect(found.filter((frame) => frame.laced).length).toBe(12);
    // The frames are where their bytes are.
    for (const frame of found) {
      expect(
        file.subarray(frame.offset, frame.offset + frame.size).every((byte) => byte === 0x55),
      ).toBe(true);
    }
  });

  it('refuses laced video blocks and a block whose frames do not fit it', () => {
    expect(() => readVideo(makeWebm({ frames: frames(2), laced: true }))).toThrow(/laced/);
    const bad = makeWebm({
      frames: frames(2),
      sounds: [{ codecId: 'A_OPUS', blocks: [{ time: 0, sizes: [5, 5, 5], lacing: 'fixed' }] }],
    });
    // Cut the lace's count so that the frames no longer divide the block.
    const damagedFile = bad.slice();
    const at = damagedFile.findIndex(
      (byte, i) => byte === 0x04 && damagedFile[i + 1] === 2 && damagedFile[i + 2] === 0x55,
    );
    expect(at).toBeGreaterThan(0);
    damagedFile[at + 1] = 3;
    expect(() => readMatroska(new VideoReader(damagedFile), true)).toThrow(VideoProblem);
  });
});

describe('Matroska: files cut short, without duration or cues', () => {
  it('reads the frames before the cut when asked to, and the elements before it', () => {
    const full = makeWebm({ frames: frames(12), perCluster: 4, unknownSizes: false });
    // The last cluster holds frames 8-11 (sizes 18-21); the cut is in the middle of frame 10.
    const cut = full.subarray(0, full.length - 21 - 20 - 10);
    const track = readMatroska(new VideoReader(cut), true);
    expect(track.sizes.length).toBe(10);
    expect(track.durationUs).toBe(400_000);
    expect(() => readMatroska(new VideoReader(cut))).toThrow(/does not fit/);
    expect(() => readVideo(cut)).toThrow(VideoProblem);
  });

  it('reads a file whose last cluster has no size, cut in the middle of a block header', () => {
    const live = makeWebm({ frames: frames(9), perCluster: 3, unknownSizes: true });
    for (let drop = 1; drop < 60; drop += 7) {
      const track = readMatroska(new VideoReader(live.subarray(0, live.length - drop)), true);
      expect(track.sizes.length).toBeGreaterThanOrEqual(5);
      expect(track.sizes.length).toBeLessThanOrEqual(9);
    }
  });

  it('takes the duration from the last frame when the file declares none', () => {
    const track = readMatroska(new VideoReader(makeWebm({ frames: frames(5) })), true);
    // The last frame lasts as long as the one before it.
    expect(track.durationUs).toBe(200_000);
    expect(
      readMatroska(new VideoReader(makeWebm({ frames: frames(5), duration: 1000 })), true)
        .durationUs,
    ).toBe(1_000_000);
  });

  it('never throws but a refusal on cut or garbled files, with the extended reader', () => {
    const files = [
      makeWebm({
        codecId: 'V_MPEG4/ISO/AVC',
        codecPrivate: AVCC,
        frames: frames(6),
        perCluster: 3,
        sounds: [{ codecId: 'A_AAC', blocks: [{ time: 0, sizes: [4, 4], lacing: 'ebml' }] }],
      }),
      makeWebm({ frames: frames(6), unknownSizes: true, blockGroups: true }),
    ];
    for (const file of files) {
      const attempt = (bytes: Uint8Array) => {
        try {
          readMatroska(new VideoReader(bytes), true);
        } catch (error) {
          if (!(error instanceof VideoProblem)) throw error;
        }
      };
      for (let length = 0; length < file.length; length++) attempt(file.subarray(0, length));
      let seed = 5;
      for (let round = 0; round < 300; round++) {
        const garbled = file.slice();
        for (let k = 0; k < 4; k++) {
          seed = (seed * 1103515245 + 12345) >>> 0;
          garbled[seed % garbled.length] = seed >>> 24;
        }
        attempt(garbled);
      }
    }
  });
});
