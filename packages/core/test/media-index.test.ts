import { describe, expect, it } from 'vitest';
import { makeMp4, makeWebm } from '../../../test-support/videos.ts';
import type { Mp4Sample, WebmFrame } from '../../../test-support/videos.ts';
import { fromBase64, toBase64 } from '../src/media/index-file/base64.ts';
import { buildMediaIndex } from '../src/media/index-file/build.ts';
import {
  frameInPage,
  frameLocation,
  headerLength,
  parseHeader,
} from '../src/media/index-file/file.ts';
import { MEDIA_INDEX_VERSION, PAGE_FRAMES, RECORD_BYTES } from '../src/media/index-file/format.ts';
import type {
  MediaIndexHeader,
  PageEntry,
  SoundIndexTrack,
} from '../src/media/index-file/format.ts';
import { emptyPeaksFile } from '../src/media/index-file/peaks-file.ts';
import { pageRecords, parseRecords, videoPageOf } from '../src/media/index-file/pages.ts';
import type { RecordTable, VideoPage } from '../src/media/index-file/pages.ts';
import { soundFirstFrame } from '../src/media/index-file/window-size.ts';
import { readVideo } from '../src/media/probe.ts';
import { videoFrameAt } from '../src/media/video-info.ts';
import { random } from '../../../test-support/random.ts';
import { vorbisConfig } from '../../../test-support/vorbis-headers.ts';

/** The presentation times (µs) of frames in decode order, with B-frames: groups of `group` frames shown out of order. */
function reordered(count: number, group: number, step: number, random01: () => number): number[] {
  const times: number[] = [];
  for (let first = 0; first < count; first += group) {
    const size = Math.min(group, count - first);
    // The group's frames in decode order: the last-shown first (a P-frame), then the others.
    const order = Array.from({ length: size }, (_, i) => i);
    if (size > 2 && random01() < 0.7) order.push(order.shift()!);
    order.reverse();
    for (const place of order) times.push((first + place) * step);
  }
  return times;
}

/** The table of the frames with `times` (decode order); a key frame every `gop`. */
function tableOf(times: number[], gop: number): RecordTable {
  return {
    offsets: times.map((_, i) => 1000 + i * 10),
    sizes: times.map(() => 10),
    times,
    flags: Uint8Array.from(times, (_, i) => (i % gop === 0 ? 3 : 0)),
  };
}

/** The pages of `table` in memory, parsed back, with the order of their frames. */
function pagesOf(table: RecordTable): { entries: PageEntry[]; pages: VideoPage[] } {
  const { entries, data } = pageRecords(table, true);
  return { entries, pages: entries.map((entry, i) => videoPageOf(parseRecords(data[i]!, entry))) };
}

/** The frame (place in presentation order) the index shows `time` ms in; same function as `videoFrameAt` on the whole table. */
function indexedFrameAt(
  entries: PageEntry[],
  pages: VideoPage[],
  durationUs: number,
  loop: boolean,
  time: number,
): number {
  const { page, atUs } = frameLocation({ pages: entries, durationUs }, loop, time);
  return entries[page]!.first + frameInPage(pages[page]!, atUs);
}

describe('the pages of a media index', () => {
  it('are in presentation order, never hold more than a page unless no cut allows, and show the frame videoFrameAt does', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const next = random(seed);
      const count = 1 + Math.floor(next() * 3 * PAGE_FRAMES);
      const group = [1, 2, 3, 4, 8][Math.floor(next() * 5)]!;
      const step = 1000 + Math.floor(next() * 20_000);
      const times = reordered(count, group, step, next);
      const table = tableOf(times, 30);
      const { entries, pages } = pagesOf(table);
      // Pages follow one another and hold every frame once.
      let first = 0;
      for (const entry of entries) {
        expect(entry.first).toBe(first);
        expect(entry.count).toBeGreaterThan(0);
        first += entry.count;
      }
      expect(first).toBe(count);
      // Every frame of a page is shown before every frame of the next.
      for (let p = 1; p < entries.length; p++) {
        expect(entries[p - 1]!.maxUs).toBeLessThan(entries[p]!.minUs);
      }
      // A page is over the size only when no cut within it was possible.
      for (const entry of entries.slice(0, -1)) {
        if (entry.count > PAGE_FRAMES) {
          for (let cut = entry.first + 1; cut <= entry.first + PAGE_FRAMES; cut++) {
            const before = Math.max(...times.slice(0, cut));
            const after = Math.min(...times.slice(cut));
            expect(before < after).toBe(false);
          }
        }
      }
      // The frame at every frame's time and at random times, the same as on the whole table.
      const presented = Float64Array.from(times).sort();
      const durationUs = presented.at(-1)! + step;
      for (const loop of [false, true]) {
        for (const at of [
          ...times,
          ...Array.from({ length: 200 }, () => next() * durationUs * 1.5),
        ]) {
          for (const time of [at / 1000, (at - 0.4) / 1000, (at + 0.4) / 1000, -5]) {
            expect(
              indexedFrameAt(entries, pages, durationUs, loop, time),
              `${seed} ${time} ${loop}`,
            ).toBe(videoFrameAt(presented, durationUs, loop, time));
          }
        }
      }
    }
  });

  it('tell where the decoding of a frame starts and ends when that is not in its page', () => {
    // Key frames every 5000 frames, so every page has frames far from one.
    const times = Array.from({ length: 12_000 }, (_, i) => i * 1000);
    const table = tableOf(times, 5000);
    const { entries } = pagesOf(table);
    for (const entry of entries) {
      const start = (n: number) => Math.floor(n / 5000) * 5000;
      expect(entry.startBefore).toBe(start(entry.first));
      const after = start(entry.first + entry.count - 1) + 5000;
      expect(entry.startAfter).toBe(Math.min(12_000, after));
    }
  });

  it('hold the records as they were written', () => {
    const table: RecordTable = {
      offsets: [123_456_789_012, 40, 7],
      sizes: [4_000_000_000, 1, 77],
      times: [-21_333, 0.5 * 1000, 99_999_999_999],
      samples: [1024, 0, 16_777_215],
      flags: Uint8Array.from([3, 0, 1]),
    };
    const { entries, data } = pageRecords(table, false);
    expect(entries).toHaveLength(1);
    expect(data[0]!.length).toBe(3 * RECORD_BYTES);
    const page = parseRecords(data[0]!, entries[0]!);
    expect([...page.offsets]).toEqual([...(table.offsets as number[])]);
    expect([...page.sizes]).toEqual([...(table.sizes as number[])]);
    expect([...page.times]).toEqual([...(table.times as number[])]);
    expect([...page.samples]).toEqual([...(table.samples as number[])]);
    expect([...page.flags]).toEqual([3, 0, 1]);
  });
});

/** The index a file's bytes give, parsed. */
function indexOf(file: Uint8Array): { header: MediaIndexHeader; bytes: Uint8Array; base: number } {
  const parts = buildMediaIndex(
    { length: file.length, read: (at, count) => file.subarray(at, at + count) },
    'a'.repeat(64),
  );
  const bytes = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    bytes.set(part, at);
    at += part.length;
  }
  const length = headerLength(bytes.subarray(0, 4));
  return { header: parseHeader(bytes.subarray(4, 4 + length)), bytes, base: 4 + length };
}

function pagesOfIndex(
  index: ReturnType<typeof indexOf>,
  track: { pages: PageEntry[] },
): ReturnType<typeof parseRecords>[] {
  return track.pages.map((entry) =>
    parseRecords(
      index.bytes.subarray(
        index.base + entry.at,
        index.base + entry.at + entry.count * RECORD_BYTES,
      ),
      entry,
    ),
  );
}

/** A block of one AAC packet at `time` ms. */
const aacAt = (time: number) => ({ time, sizes: [10] });

describe('the index of a file', () => {
  const samples: Mp4Sample[] = Array.from({ length: 9 }, (_, index) => ({
    size: 20 + index,
    duration: 40,
    key: index % 4 === 0,
  }));
  const frames: WebmFrame[] = Array.from({ length: 9 }, (_, index) => ({
    time: index * 40,
    key: index % 4 === 0,
    size: 20 + index,
  }));

  it('lists the frames of an MP4 as readVideo does', () => {
    const file = makeMp4({ samples, width: 320, height: 180 });
    const index = indexOf(file);
    const track = readVideo(file);
    const { video } = index.header;
    expect(video).toMatchObject({
      codec: 'h264',
      codecString: track.info.codecString,
      codedWidth: 320,
      codedHeight: 180,
      width: 320,
      height: 180,
      orientation: 0,
      frames: 9,
      durationUs: track.durationUs,
    });
    const [page] = pagesOfIndex(index, video!);
    expect([...page!.offsets]).toEqual([...track.offsets]);
    expect([...page!.sizes]).toEqual([...track.sizes]);
    expect([...page!.times]).toEqual([...track.times]);
    expect([...page!.flags].map((flag) => flag & 1)).toEqual([...track.keys]);
  });

  it('lists the frames of a WebM as readVideo does, and the turn of a file', () => {
    const file = makeWebm({ frames, codecId: 'V_VP8', width: 160, height: 90, roll: 90 });
    const index = indexOf(file);
    const track = readVideo(file);
    const { video } = index.header;
    expect(video).toMatchObject({
      codec: 'vp8',
      codedWidth: 160,
      codedHeight: 90,
      width: 90,
      height: 160,
    });
    expect(video!.orientation).toBeGreaterThan(3);
    const [page] = pagesOfIndex(index, video!);
    expect([...page!.offsets]).toEqual([...track.offsets]);
    expect([...page!.times]).toEqual([...track.times]);
  });

  it('counts the samples of an Opus track from the length each packet says, not from the times of the blocks', () => {
    // CELT 20 ms, CELT 2.5 ms, SILK 60 ms, two CELT 10 ms frames (code 1) and hybrid 20 ms.
    const fills = [0xf8, 0xe0, 0x38, 0xd1, 0x68];
    const file = makeWebm({
      // The one frame only makes the cluster the sound blocks are in.
      frames: [{ time: 0, key: true, size: 10 }],
      videoless: true,
      sounds: [
        {
          codecId: 'A_OPUS',
          channels: 2,
          sampleRate: 48_000,
          codecPrivate: Uint8Array.of(
            ...Buffer.from('OpusHead'),
            1,
            2,
            0x38,
            0x01,
            0x80,
            0xbb,
            0,
            0,
            0,
            0,
            0,
          ),
          // The times are in whole milliseconds (the third is at 22.5): the packets decide.
          blocks: fills.map((fill, i) => ({ time: [0, 20, 22, 83, 103][i]!, sizes: [10], fill })),
        },
      ],
    });
    const sound = indexOf(file).header.sounds[0]!;
    const [page] = pagesOfIndex(indexOf(file), sound);
    expect([...page!.times]).toEqual([0, 960, 1080, 3960, 4920]);
    expect(sound.outputFrames).toBe(5880);
  });

  it('starts a sound where its packets say, although its first blocks were put off', () => {
    const sound = (first: number) =>
      indexOf(
        makeWebm({
          frames: [{ time: 0, key: true, size: 10 }],
          videoless: true,
          sounds: [
            {
              codecId: 'A_MPEG/L3',
              channels: 2,
              sampleRate: 48_000,
              // Blocks of 24 ms from 500 ms on; one that is late has put off those after it.
              blocks: Array.from({ length: 200 }, (_, i) => ({
                time: Math.max(500 + i * 24, first + i),
                sizes: [10],
              })),
            },
          ],
        }),
      ).header.sounds[0]!;
    expect(sound(500).startUs).toBe(500_000);
    const late = sound(3500);
    expect(Math.abs(late.startUs - 500_000)).toBeLessThanOrEqual(11_000);
    expect(late.outputFrames).toBe(200 * 1152);
  });

  it('plays an MP4 track from where its edit list starts, its first time wrong or not', () => {
    const aac = (durations?: number[]) =>
      indexOf(
        makeMp4({
          samples: [],
          videoless: true,
          sounds: [
            { entry: 'mp4a', packets: 40, edit: { start: 1024 }, ...(durations && { durations }) },
          ],
        }),
      ).header.sounds[0]!;
    const placed = (track: SoundIndexTrack) => ({
      priming: track.primingFrames,
      startUs: track.startUs,
      zero: soundFirstFrame(track) - track.primingFrames,
    });
    expect(placed(aac())).toEqual({ priming: 1024, startUs: 0, zero: -1024 });
    // The first packet's time is 1,023 samples early: the edit list cuts that much more.
    const wrong = aac([1, ...Array<number>(39).fill(1024)]);
    expect(placed(wrong)).toEqual({ priming: 2047, startUs: 0, zero: -2047 });
  });

  it.each([1, 156, 311])(
    'never plays the Opus pre-skip of an MP4 track whose edit list starts %i samples into it',
    (start) => {
      const track = indexOf(
        makeMp4({
          samples: [],
          videoless: true,
          sounds: [{ entry: 'Opus', packets: 4, preSkip: 312, edit: { start } }],
        }),
      ).header.sounds[0]!;
      expect(track.primingFrames).toBe(312);
      expect(track.startUs).toBe(Math.round(((312 - start) * 1e6) / 48_000));
    },
  );

  it('takes the delay a Matroska track names off the time of its first block, for every codec once', () => {
    // 1,024 samples at 48 kHz, as a writer rounds them to nanoseconds.
    const codecDelay = 21_333_333;
    const opusHead = Uint8Array.of(
      ...Buffer.from('OpusHead'),
      1,
      2,
      0,
      4,
      0x80,
      0xbb,
      0,
      0,
      0,
      0,
      0,
    );
    const sound = (codecId: string, first: number, codecPrivate?: Uint8Array) =>
      indexOf(
        makeWebm({
          frames: [{ time: 0, key: true, size: 10 }],
          videoless: true,
          sounds: [
            {
              codecId,
              codecDelay,
              ...(codecPrivate === undefined ? {} : { codecPrivate }),
              bitDepth: 16,
              blocks: Array.from({ length: 9 }, (_, i) => ({
                time: first + i * 24,
                sizes: [4608],
              })),
            },
          ],
        }),
      ).header.sounds[0]!;
    // The clock's sample at which the first sample the decoder gives plays.
    const zero = (track: SoundIndexTrack) => soundFirstFrame(track) - track.primingFrames;
    for (const codecId of ['A_AAC', 'A_MPEG/L3', 'A_VORBIS', 'A_FLAC', 'A_PCM/INT/LIT', 'A_OPUS']) {
      expect(zero(sound(codecId, 0)), codecId).toBe(-1024);
      expect(zero(sound(codecId, 500)), codecId).toBe(24_000 - 1024);
    }
    expect(zero(sound('A_OPUS', 0, opusHead))).toBe(-1024);
  });

  it('places its sounds as its version says, which goes up when they move', () => {
    const blocks = Array.from({ length: 4 }, (_, i) => ({ time: 40 + i * 24, sizes: [4608] }));
    const matroska = ['A_AAC', 'A_MPEG/L3', 'A_OPUS', 'A_VORBIS', 'A_FLAC', 'A_PCM/INT/LIT'].map(
      (codecId) => ({ codecId, codecDelay: 10_000_000, bitDepth: 16, blocks }),
    );
    const holes = { codecId: 'A_AAC', blocks: [0, 21, 43, 500, 521, 543].map(aacAt) };
    const placesOf = (file: Uint8Array): string[] => {
      const index = indexOf(file);
      return index.header.sounds.map((track) => {
        const starts = pagesOfIndex(index, track).flatMap((page) => [...page.times]);
        const zero = soundFirstFrame(track) - track.primingFrames;
        return `${track.codec} ${zero}: ${starts.join(' ')}`;
      });
    };
    const frame = [{ time: 0, key: true, size: 10 }];
    // The first packet of a Vorbis stream gives no sound, so the second one's time is kept.
    const vorbis = {
      codecId: 'A_VORBIS',
      codecPrivate: vorbisConfig({ channels: 1, modes: [false, true] }),
      sampleRate: 44_100,
      blocks: [3, 43, 67, 91].map((time, i) => ({ time, sizes: [8], fill: i === 0 ? 0 : 2 })),
    };
    // A copy from Matroska: the edit list starts at the first packet, in the pre-skip.
    const copiedOpus = { entry: 'Opus', packets: 4, preSkip: 312, edit: { start: 0 } };
    const places = [
      ...placesOf(makeWebm({ frames: frame, videoless: true, sounds: [...matroska, holes] })),
      ...placesOf(
        makeMp4({ samples: [], videoless: true, sounds: [{ entry: 'mp4a', packets: 4 }] }),
      ),
      ...placesOf(makeWebm({ frames: frame, videoless: true, sounds: [vorbis] })),
      ...placesOf(makeMp4({ samples: [], videoless: true, sounds: [copiedOpus] })),
    ];
    const peaks = emptyPeaksFile(1, 48_000)[4];
    // Another place needs another version, or the indexes, the peaks and the loudness (`MIX_VERSION`)
    // kept from before are taken for those of the sound where it lies now.
    const VERSIONS: Record<number, { peaks: number; places: string[] }> = {
      3: {
        peaks: 3,
        places: [
          'aac 1440: 0 1024 2048 3072',
          'mp3 1440: 0 1152 2304 3456',
          'opus 1440: 0 3840 7680 11520',
          'vorbis 1440: 0 1152 2304 3456',
          'flac 1440: 0 1152 2304 3456',
          'pcm 1440: 0 1152 2304 3456',
          'aac 0: 0 1024 2048 24000 25024 26048',
          'aac 0: 0 1024 2048 3072',
          'vorbis 132: 0 0 576 1600',
          'opus -312: 0 3840 7680 11520',
        ],
      },
      4: {
        peaks: 4,
        places: [
          'aac 1440: 0 1024 2048 3072',
          'mp3 1440: 0 1152 2304 3456',
          'opus 1440: 0 3840 7680 11520',
          'vorbis 1440: 0 1152 2304 3456',
          'flac 1440: 0 1152 2304 3456',
          'pcm 1440: 0 1152 2304 3456',
          'aac 0: 0 1024 2048 24000 25024 26048',
          'aac 0: 0 1024 2048 3072',
          'vorbis 1896: 0 0 576 1600',
          'opus 0: 0 3840 7680 11520',
        ],
      },
    };
    expect({ peaks, places }).toEqual(VERSIONS[MEDIA_INDEX_VERSION]);
  });

  it('keeps all of a PCM track whose sample table states another size than a frame has', () => {
    // 16-bit stereo: 4 bytes a frame, whatever is said; an entry of whole frames is as long as said.
    for (const [packetBytes, statedBytes, frames] of [
      [4, 4, 500],
      [4, 1, 500],
      [4, 2, 500],
      [16, 16, 2000],
    ] as const) {
      const file = makeMp4({
        samples: [],
        videoless: true,
        sounds: [{ entry: 'sowt', channels: 2, packets: 500, packetBytes, statedBytes }],
      });
      const index = indexOf(file);
      const [sound] = index.header.sounds;
      const said = `${packetBytes} bytes, stated as ${statedBytes}`;
      expect(sound!.outputFrames, said).toBe(frames);
      const [page] = pagesOfIndex(index, sound!);
      expect([...page!.sizes], said).toEqual([frames * 4]);
    }
  });

  it('has a page to look in even for a track with no frame', () => {
    expect(frameLocation({ pages: [], durationUs: 0 }, false, 123)).toMatchObject({ page: 0 });
  });

  it('refuses a header that is not one', () => {
    expect(() => headerLength(new Uint8Array([0, 0, 0, 0]))).toThrow();
    expect(() => parseHeader(new TextEncoder().encode('{"format":"other"}'))).toThrow();
    expect(() =>
      parseHeader(
        new TextEncoder().encode('{"format":"osu-replay-director/media-index","version":1}'),
      ),
    ).toThrow();
  });
});

describe('base64 of codec settings', () => {
  it('round-trips bytes of every length', () => {
    for (let length = 0; length < 40; length++) {
      const bytes = Uint8Array.from({ length }, (_, i) => (i * 37 + length) & 0xff);
      expect(toBase64(bytes)).toBe(Buffer.from(bytes).toString('base64'));
      expect([...fromBase64(toBase64(bytes))]).toEqual([...bytes]);
    }
    expect(() => fromBase64('a$b')).toThrow();
  });
});
