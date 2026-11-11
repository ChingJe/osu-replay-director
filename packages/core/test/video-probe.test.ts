import { describe, expect, it } from 'vitest';
import { box, ebml, makeMp4, makeWebm } from '../../../test-support/videos.ts';
import type { Mp4Sample, WebmFrame } from '../../../test-support/videos.ts';
import { readVideo } from '../src/media/probe.ts';
import { MEDIA_LIMITS } from '../src/media/limits.ts';
import { VideoProblem, videoFrameAt } from '../src/media/video-info.ts';

/** `count` samples of 40 ms (timescale 1000), a key frame every `gop`. */
function samples(count: number, gop = 4): Mp4Sample[] {
  return Array.from({ length: count }, (_, index) => ({
    size: 10 + index,
    duration: 40,
    key: index % gop === 0,
  }));
}

function frames(count: number, gop = 4, step = 40): WebmFrame[] {
  return Array.from({ length: count }, (_, index) => ({
    time: index * step,
    key: index % gop === 0,
    size: 10 + index,
  }));
}

/** Why `bytes` are refused; fails when they are taken or anything but a refusal is thrown. */
function problem(bytes: Uint8Array): string {
  try {
    readVideo(bytes);
  } catch (error) {
    if (error instanceof VideoProblem) return error.message;
    throw error;
  }
  throw new Error('The file was taken.');
}

/** Whether `bytes` are taken; throws anything but a refusal. */
function taken(bytes: Uint8Array): boolean {
  try {
    readVideo(bytes);
    return true;
  } catch (error) {
    if (error instanceof VideoProblem) return false;
    throw error;
  }
}

describe('readVideo: MP4', () => {
  it('reads an H.264 track: codec, size, times, keys and where each frame is', () => {
    const file = makeMp4({ samples: samples(6), width: 320, height: 180, audio: 'mp4a' });
    const track = readVideo(file);
    expect(track.info).toEqual({
      type: 'mp4',
      codec: 'h264',
      codecString: 'avc1.64001f',
      width: 320,
      height: 180,
      durationMs: 240,
      frames: 6,
      keyFrames: 2,
      audio: 'mp4a',
    });
    expect([...track.times]).toEqual([0, 40_000, 80_000, 120_000, 160_000, 200_000]);
    expect([...track.keys]).toEqual([1, 0, 0, 0, 1, 0]);
    expect(track.description).toEqual(Uint8Array.of(1, 100, 0, 31, 0xff, 0xe0, 0));
    // Each frame's bytes are one NAL unit of its index.
    for (let i = 0; i < 6; i++) {
      const bytes = file.subarray(track.offsets[i]!, track.offsets[i]! + track.sizes[i]!);
      expect(bytes.length).toBe(10 + i);
      expect(bytes.subarray(5).every((byte) => byte === i)).toBe(true);
    }
  });

  it('orders frames by presentation time (B-frames) and applies the edit list', () => {
    // Decode order I P B B: presented I B B P.
    const reordered: Mp4Sample[] = [
      { size: 5, duration: 40, offset: 40, key: true },
      { size: 5, duration: 40, offset: 120, key: false },
      { size: 5, duration: 40, offset: 0, key: false },
      { size: 5, duration: 40, offset: 0, key: false },
    ];
    const track = readVideo(makeMp4({ samples: reordered, edit: { start: 40 } }));
    expect([...track.times]).toEqual([0, 120_000, 40_000, 80_000]);
    expect([...track.order]).toEqual([0, 2, 3, 1]);
    expect([...track.presented]).toEqual([0, 40_000, 80_000, 120_000]);
    expect(track.durationUs).toBe(160_000);
    const delayed = readVideo(makeMp4({ samples: samples(2), edit: { delay: 500 } }));
    expect([...delayed.times]).toEqual([500_000, 540_000]);
  });

  it('reads chunks of several samples, compact sizes and other timescales', () => {
    const track = readVideo(
      makeMp4({ samples: samples(7), perChunk: 3, compactSizes: true, timescale: 90_000 }),
    );
    expect([...track.sizes]).toEqual([10, 11, 12, 13, 14, 15, 16]);
    expect(track.times[1]).toBeCloseTo(444, 0);
    let at = track.offsets[0]!;
    for (let i = 0; i < 7; i++) {
      expect(track.offsets[i]).toBe(at);
      at += track.sizes[i]!;
    }
  });

  it('names AV1 and VP9 for WebCodecs', () => {
    expect(readVideo(makeMp4({ codec: 'av01', samples: samples(2) })).info.codecString).toBe(
      'av01.0.08M.08',
    );
    const vp9 = readVideo(makeMp4({ codec: 'vp09', samples: samples(2) }));
    expect(vp9.info.codecString).toBe('vp09.00.31.08');
    expect(vp9.description).toBeNull();
  });

  it('refuses other codecs, fragmented and encrypted files', () => {
    expect(problem(makeMp4({ codec: 'hvc1', samples: samples(2) }))).toMatch(
      /codec \(hvc1\) is not supported/,
    );
    expect(problem(makeMp4({ codec: 'mp4v', samples: samples(2) }))).toMatch(/not supported/);
    expect(problem(makeMp4({ codec: 'encv', samples: samples(2) }))).toMatch(/encrypted/);
    expect(problem(makeMp4({ samples: samples(2), fragmented: true }))).toMatch(/Fragmented/);
  });

  it('refuses H.264 that does not start with an IDR picture', () => {
    const open = samples(4).map((sample) => ({ ...sample, idr: false }));
    expect(problem(makeMp4({ samples: open }))).toMatch(
      /does not start with a picture its decoder/,
    );
  });

  it('refuses a file without a video track or starting with a non-key frame', () => {
    const noKey = samples(3).map((sample) => ({ ...sample, key: false }));
    expect(problem(makeMp4({ samples: noKey }))).toMatch(/key frame/);
    const ftyp = box('ftyp', Uint8Array.of(0x69, 0x73, 0x6f, 0x6d, 0, 0, 0, 0));
    expect(problem(new Uint8Array([...ftyp, ...box('moov')]))).toMatch(/no video track/);
    expect(problem(ftyp)).toMatch(/no moov/);
  });
});

describe('readVideo: WebM', () => {
  it('reads a VP9 track of simple blocks over several clusters', () => {
    const track = readVideo(
      makeWebm({ frames: frames(9), perCluster: 4, width: 1280, height: 720, audio: 'A_OPUS' }),
    );
    expect(track.info).toMatchObject({
      type: 'webm',
      codec: 'vp9',
      codecString: 'vp09.00.31.08',
      width: 1280,
      height: 720,
      frames: 9,
      keyFrames: 3,
      audio: 'A_OPUS',
      // The last frame lasts as long as the one before it.
      durationMs: 360,
    });
    expect([...track.presented]).toEqual(Array.from({ length: 9 }, (_, i) => i * 40_000));
    expect([...track.sizes]).toEqual(Array.from({ length: 9 }, (_, i) => 10 + i));
  });

  it('takes the declared duration, VP9 settings and a key frame header', () => {
    const declared = readVideo(makeWebm({ frames: frames(3), duration: 1000 }));
    expect(declared.info.durationMs).toBe(1000);
    const settings = readVideo(
      makeWebm({ frames: frames(2), codecPrivate: Uint8Array.of(1, 1, 2, 2, 1, 41, 3, 1, 10) }),
    );
    expect(settings.info.codecString).toBe('vp09.02.41.10');
    // frame_marker 2, profile 2 (low 0, high 1), show_existing 0, key, show, not error resilient,
    // sync code, then 12 bits.
    const header = Uint8Array.of(0b1001_0010, 0x49, 0x83, 0x42, 0b1000_0000);
    const fromHeader = readVideo(makeWebm({ frames: frames(2), firstFrame: header }));
    expect(fromHeader.info.codecString).toBe('vp09.02.10.12');
  });

  it('reads files of unknown sizes (as recorders write them) and block groups', () => {
    const live = readVideo(makeWebm({ frames: frames(6), perCluster: 2, unknownSizes: true }));
    expect(live.info.frames).toBe(6);
    expect([...live.times]).toEqual(Array.from({ length: 6 }, (_, i) => i * 40_000));
    const groups = readVideo(makeWebm({ frames: frames(5), blockGroups: true }));
    expect([...groups.keys]).toEqual([1, 0, 0, 0, 1]);
  });

  it('names VP8 and AV1', () => {
    expect(readVideo(makeWebm({ codecId: 'V_VP8', frames: frames(2) })).info.codecString).toBe(
      'vp8',
    );
    const av1 = readVideo(
      makeWebm({
        codecId: 'V_AV1',
        codecPrivate: Uint8Array.of(0x81, 0x24, 0x4c, 0),
        frames: frames(2),
      }),
    );
    expect(av1.info.codecString).toBe('av01.1.04M.10');
    expect(problem(makeWebm({ codecId: 'V_AV1', frames: frames(2) }))).toMatch(/AV1 settings/);
  });

  it('refuses other codecs, laced and encoded frames, and other documents', () => {
    expect(problem(makeWebm({ codecId: 'V_MPEG4/ISO/AVC', frames: frames(2) }))).toMatch(
      /V_MPEG4\/ISO\/AVC\) is not supported/,
    );
    expect(problem(makeWebm({ frames: frames(2), laced: true }))).toMatch(/laced/);
    expect(problem(makeWebm({ frames: frames(2), encoded: true }))).toMatch(
      /compressed or encrypted/,
    );
    expect(problem(makeWebm({ frames: frames(2), docType: 'other' }))).toMatch(/not a WebM/);
    expect(problem(makeWebm({ frames: [{ time: 0, key: false, size: 3 }] }))).toMatch(/key frame/);
  });
});

describe('readVideo from a source read a part at a time', () => {
  it('reads the same track, in few large parts', () => {
    for (const file of [
      makeMp4({ samples: samples(40), audio: 'mp4a' }),
      makeWebm({ frames: frames(40), perCluster: 5, unknownSizes: true }),
    ]) {
      let reads = 0;
      const source = {
        length: file.length,
        read: (at: number, count: number) => {
          reads++;
          expect(at + count).toBeLessThanOrEqual(file.length);
          return file.slice(at, at + count);
        },
      };
      const read = readVideo(source);
      expect(read).toEqual(readVideo(file));
      expect(reads).toBeLessThan(10);
    }
  });
});

describe('readVideo of files larger than the reading window, a part at a time', () => {
  /** `file` as a source read a part at a time, counting the parts read. */
  const source = (file: Uint8Array) => {
    const counted = {
      reads: 0,
      length: file.length,
      read: (at: number, count: number) => {
        counted.reads++;
        return file.slice(at, at + count);
      },
    };
    return counted;
  };
  const big = (count: number): Mp4Sample[] =>
    Array.from({ length: count }, (_, index) => ({
      size: 3000,
      duration: 40,
      key: index % 25 === 0,
    }));

  it('reads an MP4 whose moov box follows its samples as it reads it in memory', () => {
    const file = makeMp4({ samples: big(300), moovLast: true, audio: 'mp4a' });
    expect(file.length).toBeGreaterThan(800_000);
    const read = source(file);
    expect(readVideo(read)).toEqual(readVideo(file));
  });

  it('reads a WebM of many clusters as it reads it in memory', () => {
    const many = Array.from({ length: 300 }, (_, index) => ({
      time: index * 40,
      key: index % 25 === 0,
      size: 3000,
    }));
    for (const unknownSizes of [false, true]) {
      const file = makeWebm({ frames: many, perCluster: 25, unknownSizes });
      expect(file.length).toBeGreaterThan(800_000);
      expect(readVideo(source(file))).toEqual(readVideo(file));
    }
  });
});

/** Frames in the file of tables far apart: many, to read quickly. */
const SPREAD_FRAMES = 150_000;

describe('readVideo: limits and hostile files', () => {
  it('refuses videos beyond the limits', () => {
    expect(problem(makeMp4({ samples: samples(2), width: MEDIA_LIMITS.side + 1 }))).toMatch(
      /larger than 3840 pixels/,
    );
    expect(problem(makeMp4({ samples: samples(2), height: 0 }))).toMatch(/no pixels/);
    const long = [{ size: 4, duration: MEDIA_LIMITS.durationMs + 1, key: true }];
    expect(problem(makeMp4({ samples: long }))).toMatch(/longer than 12 hours/);
    expect(problem(makeWebm({ frames: frames(2), duration: MEDIA_LIMITS.durationMs + 1 }))).toMatch(
      /longer than 12 hours/,
    );
    expect(problem(Uint8Array.of(1, 2, 3, 4, 5, 6, 7, 8))).toMatch(/not an MP4 or WebM/);
  });

  it('refuses too many frames before keeping them', () => {
    const many = Array.from({ length: 101 }, (_, index) => ({
      size: 1,
      duration: 1,
      key: index === 0,
    }));
    const small = { frames: 100, parts: MEDIA_LIMITS.parts };
    expect(() => readVideo(makeMp4({ samples: many }), small)).toThrow(/more than 100 frames/);
  });

  it('refuses tables that claim more entries than their box holds, quickly', () => {
    const file = makeMp4({ samples: samples(4) });
    // Every sample count and table length set to 4 billion.
    const huge = file.slice();
    const view = new DataView(huge.buffer);
    for (const type of ['stts', 'stsz', 'stco', 'stsc', 'stss', 'ctts']) {
      const at = findType(huge, type);
      // The entry count follows the version and flags (in stsz, after the fixed size).
      view.setUint32(at + (type === 'stsz' ? 16 : 12), 0xffffffff);
      const started = performance.now();
      expect(taken(huge), type).toBe(false);
      expect(performance.now() - started).toBeLessThan(1000);
      huge.set(file);
    }
  });

  it('reads sample tables far apart in the file in few parts and quickly', () => {
    const many = Array.from({ length: SPREAD_FRAMES }, (_, index) => ({
      size: 5,
      duration: 1,
      key: index === 0,
    }));
    const file = makeMp4({ samples: many, spreadTables: 200_000 });
    let reads = 0;
    let copied = 0;
    const started = performance.now();
    const track = readVideo({
      length: file.length,
      read: (at, count) => {
        reads++;
        copied += count;
        return file.slice(at, at + count);
      },
    });
    expect(track.info.frames).toBe(SPREAD_FRAMES);
    expect(reads).toBeLessThan(100);
    expect(copied).toBeLessThan(4 * file.length);
    expect(performance.now() - started).toBeLessThan(2000);
  });

  it('refuses a file of countless tiny elements', () => {
    // Void elements of no data, two bytes each.
    const parts = 1_000;
    const voids = new Uint8Array(2 * (parts + 10));
    for (let i = 0; i < voids.length; i += 2) voids.set([0xec, 0x80], i);
    const header = ebml(0x1a45dfa3, [
      ebml(0x4282, [Uint8Array.from('webm', (c) => c.charCodeAt(0))]),
    ]);
    const file = new Uint8Array([...header, ...ebml(0x18538067, [voids])]);
    const started = performance.now();
    expect(() => readVideo(file, { frames: MEDIA_LIMITS.frames, parts })).toThrow(/too many parts/);
    expect(performance.now() - started).toBeLessThan(3000);
  });

  it('never throws but a refusal on cut or garbled files', () => {
    const files = [
      makeMp4({ samples: samples(5), audio: 'mp4a' }),
      makeMp4({ codec: 'av01', samples: samples(3), edit: { delay: 10, start: 0 } }),
      makeWebm({ frames: frames(5), perCluster: 2 }),
      makeWebm({ frames: frames(5), unknownSizes: true, blockGroups: true }),
    ];
    for (const file of files) {
      for (let length = 0; length < file.length; length++) {
        expect(() => taken(file.subarray(0, length))).not.toThrow();
      }
      let seed = 7;
      for (let round = 0; round < 300; round++) {
        const garbled = file.slice();
        for (let k = 0; k < 4; k++) {
          seed = (seed * 1103515245 + 12345) >>> 0;
          garbled[seed % garbled.length] = seed >>> 24;
        }
        expect(() => taken(garbled)).not.toThrow();
      }
    }
  });
});

/** Where the box `type` starts (its size field). */
function findType(bytes: Uint8Array, type: string): number {
  const codes = [...type].map((c) => c.charCodeAt(0));
  for (let i = 4; i + 4 <= bytes.length; i++) {
    if (codes.every((code, k) => bytes[i + k] === code)) return i - 4;
  }
  throw new Error(`No ${type}`);
}

describe('videoFrameAt', () => {
  // Frames at 0, 40, 80, 120 ms; 160 ms long.
  const presented = [0, 40_000, 80_000, 120_000];
  const at = (time: number, loop = false) => videoFrameAt(presented, 160_000, loop, time);

  it('shows the last frame at or before the time', () => {
    expect([at(0), at(39.9), at(40), at(79), at(80), at(125)]).toEqual([0, 0, 1, 1, 2, 3]);
    // A time a hair before a frame because of rounding still shows it.
    expect(at(40 - 1e-7)).toBe(1);
  });

  it('shows the first frame before the start', () => {
    expect([at(-100), at(Number.NaN), videoFrameAt([20_000, 60_000], 100_000, false, 10)]).toEqual([
      0, 0, 0,
    ]);
  });

  it('holds the last frame after the end, or wraps when looping', () => {
    expect([at(160), at(10_000)]).toEqual([3, 3]);
    expect([at(160, true), at(200, true), at(330, true), at(10_000, true)]).toEqual([0, 1, 0, 2]);
  });

  it('shows the frame of the start before it, frames trimmed before it included', () => {
    // Two frames before the start, as an edit list that trims the start of a track leaves them.
    const trimmed = [-80_000, -40_000, 0, 40_000];
    for (const time of [0, -5, Number.NaN]) {
      expect(videoFrameAt(trimmed, 80_000, true, time)).toBe(2);
    }
    expect(videoFrameAt(trimmed, 80_000, true, 20)).toBe(2);
    expect(videoFrameAt([-10_000, 30_000], 60_000, false, 0)).toBe(0);
  });

  it('shows nothing but frame 0 of an empty table', () => {
    expect(videoFrameAt([], 0, true, 50)).toBe(0);
  });
});
