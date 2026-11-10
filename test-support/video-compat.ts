/**
 * Files for checking that the reader behind Add file (`readVideo`) takes and refuses what it did
 * before the readers learned more: every fixture of the video tests, files with the optional parts
 * a reader of the new kind looks into (names, edit lists, colour, projection) made odd, and cut and
 * garbled copies of some. `describeRead` sums up what a reader answered, so that the answers of an
 * old version of the reader (kept in `packages/core/test/video-compat.golden.json`) can be
 * compared with the answers of this one.
 */

import { avcRecord, colrBox, settingsBox } from './codec-records.ts';
import { box, ebml, makeFragmentedMp4, makeMp4, makeWebm } from './videos.ts';
import type { Mp4Sample, WebmFrame } from './videos.ts';

const samples = (count: number, gop = 4): Mp4Sample[] =>
  Array.from({ length: count }, (_, index) => ({
    size: 10 + index,
    duration: 40,
    key: index % gop === 0,
  }));

const frames = (count: number, gop = 4): WebmFrame[] =>
  Array.from({ length: count }, (_, index) => ({
    time: index * 40,
    key: index % gop === 0,
    size: 10 + index,
  }));

const u32 = (value: number) =>
  Uint8Array.of(value >>> 24, (value >> 16) & 255, (value >> 8) & 255, value & 255);

/** An `elst` box of version 1 with entries `[duration, media time]`. */
function elstV1(entries: readonly (readonly [bigint, bigint])[]): Uint8Array {
  const fields = entries.flatMap(([duration, time]) => {
    const out = new Uint8Array(20);
    const view = new DataView(out.buffer);
    view.setBigUint64(0, duration);
    view.setBigInt64(8, time);
    view.setUint16(16, 1);
    return [out];
  });
  return box('edts', box('elst', Uint8Array.of(1, 0, 0, 0), u32(entries.length), ...fields));
}

/** The files of the checks, by name. */
export function compatFixtures(): Record<string, Uint8Array> {
  const named = (text: string) =>
    box(
      'name',
      Uint8Array.from(text, (c) => c.charCodeAt(0)),
    );
  return {
    'mp4 basic': makeMp4({ samples: samples(6), audio: 'mp4a' }),
    'mp4 b-frames': makeMp4({
      samples: [
        { size: 5, duration: 40, offset: 40, key: true },
        { size: 5, duration: 40, offset: 120, key: false },
        { size: 5, duration: 40, offset: 0, key: false },
        { size: 5, duration: 40, offset: 0, key: false },
      ],
      edit: { start: 40 },
    }),
    'mp4 delay': makeMp4({ samples: samples(2), edit: { delay: 500 } }),
    'mp4 chunks': makeMp4({
      samples: samples(7),
      perChunk: 3,
      compactSizes: true,
      timescale: 90_000,
    }),
    'mp4 moov last': makeMp4({ samples: samples(30), moovLast: true, audio: 'mp4a' }),
    'mp4 av1': makeMp4({ codec: 'av01', samples: samples(2) }),
    'mp4 vp9': makeMp4({ codec: 'vp09', samples: samples(2) }),
    'mp4 hevc': makeMp4({ codec: 'hvc1', samples: samples(2) }),
    'mp4 mpeg4': makeMp4({ codec: 'mp4v', samples: samples(2) }),
    'mp4 encrypted': makeMp4({ codec: 'encv', samples: samples(2) }),
    'mp4 mvex': makeMp4({ samples: samples(2), fragmented: true }),
    'mp4 fragments': makeFragmentedMp4({ samples: samples(8), perFragment: 4 }),
    'mp4 open gop': makeMp4({ samples: samples(4).map((s) => ({ ...s, idr: false })) }),
    'mp4 no key': makeMp4({ samples: samples(3).map((s) => ({ ...s, key: false })) }),
    'mp4 too wide': makeMp4({ samples: samples(2), width: 4000 }),
    'mp4 no height': makeMp4({ samples: samples(2), height: 0 }),
    'mp4 long': makeMp4({ samples: [{ size: 4, duration: 10 * 60_000 + 1, key: true }] }),
    'mp4 quicktime brand': makeMp4({ samples: samples(5), brand: 'qt  ', audio: 'sowt' }),
    'mp4 no ftyp': makeMp4({ samples: samples(5), noFtyp: true }),
    'mp4 sound only': makeMp4({ samples: [], videoless: true, sounds: [{ entry: 'mp4a' }] }),
    'mp4 heic brand': makeMp4({ samples: samples(2), brand: 'heic' }),
    'mp4 colour and record': makeMp4({
      samples: samples(4),
      record: settingsBox('avcC', avcRecord({ colour: { primaries: 9, transfer: 16, matrix: 9 } })),
      entryBoxes: [colrBox('nclx', 9, 16, 9)],
      matrix: [0, 1, -1, 0],
    }),
    // The optional parts a reader that looks into names and edit lists meets.
    'mp4 udta name': makeMp4({ samples: samples(4), videoUdta: named('Camera') }),
    'mp4 udta name and terminator': makeMp4({
      samples: samples(4),
      videoUdta: new Uint8Array([...named('Camera'), 0, 0, 0, 0]),
    }),
    'mp4 udta stray bytes': makeMp4({ samples: samples(4), videoUdta: Uint8Array.of(1, 2, 3) }),
    'mp4 udta only terminator': makeMp4({ samples: samples(4), videoUdta: new Uint8Array(4) }),
    'mp4 udta cut name': makeMp4({
      samples: samples(4),
      videoUdta: Uint8Array.of(0, 0, 0, 40, 110, 97, 109, 101, 65),
    }),
    'mp4 udta huge name': makeMp4({
      samples: samples(4),
      videoUdta: box('name', new Uint8Array(5000)),
    }),
    'mp4 elst v1 huge second entry': makeMp4({
      samples: samples(4),
      rawEdts: elstV1([
        [1000n, 0n],
        [2n ** 63n, 0n],
      ]),
    }),
    'mp4 elst v1 two entries': makeMp4({
      samples: samples(4),
      rawEdts: elstV1([
        [500n, -1n],
        [1000n, 40n],
      ]),
    }),
    'mp4 elst zero duration': makeMp4({ samples: samples(4), rawEdts: elstV1([[0n, 0n]]) }),
    'webm basic': makeWebm({ frames: frames(9), perCluster: 4, audio: 'A_OPUS' }),
    'webm duration': makeWebm({ frames: frames(3), duration: 1000 }),
    'webm unknown sizes': makeWebm({ frames: frames(6), perCluster: 2, unknownSizes: true }),
    'webm block groups': makeWebm({ frames: frames(5), blockGroups: true }),
    'webm vp8': makeWebm({ codecId: 'V_VP8', frames: frames(2) }),
    'webm av1': makeWebm({
      codecId: 'V_AV1',
      codecPrivate: Uint8Array.of(0x81, 0x24, 0x4c, 0),
      frames: frames(2),
    }),
    'webm av1 no settings': makeWebm({ codecId: 'V_AV1', frames: frames(2) }),
    'webm h264': makeWebm({
      codecId: 'V_MPEG4/ISO/AVC',
      codecPrivate: avcRecord({}),
      frames: frames(4),
      docType: 'matroska',
    }),
    'webm laced video': makeWebm({ frames: frames(2), laced: true }),
    'webm encoded': makeWebm({ frames: frames(2), encoded: true }),
    'webm other document': makeWebm({ frames: frames(2), docType: 'other' }),
    'webm no key': makeWebm({ frames: [{ time: 0, key: false, size: 3 }] }),
    'webm long': makeWebm({ frames: frames(2), duration: 10 * 60_000 + 1 }),
    'webm sounds': makeWebm({
      frames: frames(8),
      perCluster: 4,
      sounds: [
        { codecId: 'A_AAC', name: 'Desktop', blocks: [{ time: 0, sizes: [4, 4], lacing: 'xiph' }] },
        { codecId: 'A_OPUS', blocks: [{ time: 80, sizes: [5, 5, 5], lacing: 'fixed' }] },
      ],
    }),
    'webm colour and roll': makeWebm({
      frames: frames(4),
      colour: { matrix: 9, transfer: 16, primaries: 9, range: 2, bits: 10 },
      roll: 90,
      interlaced: 1,
      alpha: true,
      dolby: true,
    }),
    // Optional elements made odd.
    'webm audio rate of three bytes': makeWebm({
      frames: frames(3),
      sounds: [{ codecId: 'A_OPUS', audioRaw: [ebml(0xb5, [Uint8Array.of(1, 2, 3)])] }],
    }),
    'webm audio element too big': makeWebm({
      frames: frames(3),
      sounds: [{ codecId: 'A_OPUS', audioRaw: [Uint8Array.of(0x9f, 0x88, 1)] }],
    }),
    'webm colour element too big': makeWebm({
      frames: frames(3),
      videoRaw: [Uint8Array.of(0x55, 0xb0, 0x88, 0x55, 0xb1, 0x81, 9)],
    }),
    'webm colour number too long': makeWebm({
      frames: frames(3),
      videoRaw: [ebml(0x55b0, [ebml(0x55b1, [new Uint8Array(9)])])],
    }),
    'webm roll of three bytes': makeWebm({
      frames: frames(3),
      videoRaw: [ebml(0x7670, [ebml(0x7675, [Uint8Array.of(1, 2, 3)])])],
    }),
    'webm encodings with a bad child': makeWebm({
      frames: frames(3),
      encoded: true,
      trackRaw: [ebml(0x6d80, [Uint8Array.of(0x62, 0x40, 0x90, 1)])],
    }),
    'webm addition mapping bad': makeWebm({
      frames: frames(3),
      trackRaw: [Uint8Array.of(0x41, 0xe4, 0x90, 0x41, 0xe7, 0x88)],
    }),
    'webm track name bad': makeWebm({
      frames: frames(3),
      trackRaw: [Uint8Array.of(0x53, 0x6e, 0x90, 65)],
    }),
    'webm language bad': makeWebm({
      frames: frames(3),
      trackRaw: [Uint8Array.of(0x22, 0xb5, 0x9c, 0x90, 65)],
    }),
    'webm cut': makeWebm({ frames: frames(12), perCluster: 4, cut: 40 }),
    'webm live cut': makeWebm({ frames: frames(12), perCluster: 4, unknownSizes: true, cut: 40 }),
    'junk bytes': Uint8Array.of(1, 2, 3, 4, 5, 6, 7, 8),
    empty: new Uint8Array(0),
  };
}

/** What a reader answered for `bytes`: its info, or the sentence it refused with. */
export function describeRead(
  read: (bytes: Uint8Array) => { info: unknown },
  bytes: Uint8Array,
): string {
  try {
    return `ok ${JSON.stringify(read(bytes).info)}`;
  } catch (error) {
    if (!(error instanceof Error)) return 'thrown';
    // The refusal for reading past the end of the file is a kind of refusal of its own now.
    const kind =
      error.constructor.name === 'CutShortProblem' ? 'VideoProblem' : error.constructor.name;
    return `${kind} ${error.message}`;
  }
}

/** The cut and garbled copies of the files that are swept, by name. */
export function sweptCopies(): Record<string, Uint8Array[]> {
  const fixtures = compatFixtures();
  const copies: Record<string, Uint8Array[]> = {};
  for (const name of [
    'mp4 colour and record',
    'mp4 udta name and terminator',
    'webm sounds',
    'webm colour and roll',
    'mp4 basic',
  ]) {
    const file = fixtures[name]!;
    const list: Uint8Array[] = [];
    const step = Math.max(1, Math.floor(file.length / 60));
    for (let length = 0; length < file.length; length += step) list.push(file.subarray(0, length));
    let seed = 7;
    for (let round = 0; round < 60; round++) {
      const garbled = file.slice();
      for (let k = 0; k < 4; k++) {
        seed = (seed * 1103515245 + 12345) >>> 0;
        garbled[seed % garbled.length] = seed >>> 24;
      }
      list.push(garbled);
    }
    copies[name] = list;
  }
  return copies;
}
