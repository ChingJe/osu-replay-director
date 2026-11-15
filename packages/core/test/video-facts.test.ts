import { describe, expect, it } from 'vitest';
import {
  MATRICES,
  av1Record,
  avcRecord,
  colrBox,
  dolbyBox,
  fielBox,
  hevcRecord,
  settingsBox,
  vp9Record,
} from '../../../test-support/codec-records.ts';
import type { SpsOptions } from '../../../test-support/codec-records.ts';
import { makeMp4, makeWebm, makeFragmentedMp4 } from '../../../test-support/videos.ts';
import type { Mp4Options, Mp4Sample } from '../../../test-support/videos.ts';
import { FrameRateCounter } from '../src/media/frame-rate.ts';
import { openMatroska } from '../src/media/matroska/open.ts';
import { matroskaVideoFacts } from '../src/media/matroska/video-facts.ts';
import { openMp4 } from '../src/media/mp4/movie.ts';
import { movieTimings } from '../src/media/mp4/timing.ts';
import { mp4VideoFacts } from '../src/media/mp4/video-facts.ts';
import { multiplyMatrices, orientationOfMatrix } from '../src/media/orientation.ts';
import { VideoReader } from '../src/media/reader.ts';

const samples = (count: number, duration = 40): Mp4Sample[] =>
  Array.from({ length: count }, (_, index) => ({ size: 12, duration, key: index % 4 === 0 }));

function facts(options: Partial<Mp4Options>) {
  const reader = new VideoReader(makeMp4({ samples: samples(6), ...options }));
  const movie = openMp4(reader, true);
  return mp4VideoFacts(
    reader,
    movie,
    movieTimings(reader, movie, [movie.video!]).get(movie.video!)!,
  )!;
}

const avc = (options: SpsOptions) => ({ record: settingsBox('avcC', avcRecord(options)) });

describe('video facts of MP4: the QuickTime terminator', () => {
  const hevc = (tail: number[]) => ({
    codec: 'hvc1',
    record: settingsBox('hvcC', hevcRecord({})),
    entryBoxes: [colrBox('nclx', 9, 18, 9), new Uint8Array(tail)],
  });

  it('accepts four zero bytes ending a sample entry and still reads its boxes', () => {
    expect(facts(hevc([0, 0, 0, 0]))).toMatchObject({ codec: 'hevc', bitDepth: 10 });
    expect(facts(hevc([0, 0, 0, 0])).colour).toEqual(facts(hevc([])).colour);
    expect(facts(hevc([])).colour).not.toBeNull();
  });

  it('still refuses a short remainder that is not zero', () => {
    expect(() => facts(hevc([0, 0, 1, 0]))).toThrow(/box is cut short/);
  });
});

describe('video facts of MP4: the codec settings', () => {
  it('reads the profile, level, bit depth, chroma format and scan of H.264', () => {
    expect(facts(avc({}))).toMatchObject({
      codec: 'h264',
      codecName: 'H.264',
      profile: 100,
      profileName: 'High',
      level: '3.1',
      bitDepth: 8,
      chroma: '4:2:0',
      progressive: true,
      colour: null,
    });
    expect(facts(avc({ profile: 66, level: 40 }))).toMatchObject({
      profileName: 'Baseline',
      level: '4.0',
      bitDepth: 8,
      chroma: '4:2:0',
    });
    expect(facts(avc({ profile: 110, bitDepth: 10, scaling: true }))).toMatchObject({
      profileName: 'High 10',
      bitDepth: 10,
      chroma: '4:2:0',
    });
    expect(
      facts(avc({ profile: 122, bitDepth: 10, chromaFormat: 2, progressive: false })),
    ).toMatchObject({
      profileName: 'High 4:2:2',
      chroma: '4:2:2',
      progressive: false,
    });
    expect(facts(avc({ profile: 244, chromaFormat: 3 }))).toMatchObject({
      chroma: '4:4:4',
      bitDepth: 8,
    });
  });

  it('reads the colour of the H.264 usability information, and the colr box over it', () => {
    const vui = avc({ colour: { primaries: 9, transfer: 16, matrix: 9, fullRange: true } });
    expect(facts(vui).colour).toEqual({ primaries: 9, transfer: 16, matrix: 9, fullRange: true });
    const both = facts({ ...vui, entryBoxes: [colrBox('nclx', 1, 1, 1, false)] });
    expect(both.colour).toEqual({ primaries: 1, transfer: 1, matrix: 1, fullRange: false });
    expect(facts({ entryBoxes: [colrBox('nclc', 6, 1, 6)] }).colour).toEqual({
      primaries: 6,
      transfer: 1,
      matrix: 6,
      fullRange: null,
    });
  });

  it('reads HEVC, with its HLG colour and Dolby Vision', () => {
    const hevc = facts({
      codec: 'hvc1',
      record: settingsBox('hvcC', hevcRecord({})),
      entryBoxes: [colrBox('nclx', 9, 18, 9), dolbyBox()],
    });
    expect(hevc).toMatchObject({
      codec: 'hevc',
      profileName: 'Main 10',
      level: '4.0',
      bitDepth: 10,
      chroma: '4:2:0',
      colour: { primaries: 9, transfer: 18, matrix: 9 },
      dolbyVision: true,
    });
    expect(facts({ codec: 'dvh1', record: settingsBox('hvcC', hevcRecord({})) }).dolbyVision).toBe(
      true,
    );
    expect(
      facts({
        codec: 'hvc1',
        record: settingsBox('hvcC', hevcRecord({ profile: 1, bitDepth: 8 })),
      }),
    ).toMatchObject({
      dolbyVision: false,
      bitDepth: 8,
    });
  });

  it('reads VP9 and AV1', () => {
    expect(
      facts({
        codec: 'vp09',
        record: settingsBox('vpcC', vp9Record({ profile: 2, bitDepth: 10, colour: [9, 16, 9] })),
      }),
    ).toMatchObject({
      codec: 'vp9',
      profileName: 'Profile 2',
      bitDepth: 10,
      chroma: '4:2:0',
      colour: { primaries: 9, transfer: 16, matrix: 9 },
    });
    expect(
      facts({ codec: 'vp09', record: settingsBox('vpcC', vp9Record({ profile: 1, chroma: 3 })) })
        .chroma,
    ).toBe('4:4:4');
    expect(
      facts({ codec: 'av01', record: settingsBox('av1C', av1Record({ bitDepth: 10 })) }),
    ).toMatchObject({
      codec: 'av1',
      profileName: 'Main',
      level: '4.0',
      bitDepth: 10,
      chroma: '4:2:0',
    });
    expect(
      facts({ codec: 'av01', record: settingsBox('av1C', av1Record({ subY: false })) }).chroma,
    ).toBe('4:2:2');
  });

  it('names the codecs that are converted, and tells ProRes transparency and interlaced fields', () => {
    expect(facts({ codec: 'apcn', record: new Uint8Array(0) })).toMatchObject({
      codec: 'prores',
      profile: null,
    });
    expect(facts({ codec: 'ap4h', record: new Uint8Array(0), entryDepth: 32 }).alpha).toBe(true);
    expect(facts({ codec: 'ap4h', record: new Uint8Array(0), entryDepth: 24 }).alpha).toBe(false);
    expect(facts({ codec: 'mp4v', record: new Uint8Array(0) }).codec).toBe('mpeg4');
    expect(facts({ codec: 'zzzz', record: new Uint8Array(0) })).toMatchObject({
      codec: 'other',
      codecName: 'zzzz',
    });
    expect(facts({ codec: 'encv', record: new Uint8Array(0) }).encrypted).toBe(true);
    expect(facts({ entryBoxes: [fielBox(2, 6)] }).progressive).toBe(false);
    expect(facts({ entryBoxes: [fielBox(1, 0)] }).progressive).toBeNull();
  });
});

describe('video facts of MP4: how the picture is turned', () => {
  it('turns every matrix of the eight orientations, and swaps the sides of the transposed ones', () => {
    for (const [index, matrix] of MATRICES.entries()) {
      const found = facts({ matrix, width: 1920, height: 1080 });
      expect(found.orientation).toBe(index);
      expect(found.unsupportedTurn).toBe(false);
      expect([found.storedWidth, found.storedHeight]).toEqual([1920, 1080]);
      expect([found.width, found.height]).toEqual(index >= 4 ? [1080, 1920] : [1920, 1080]);
    }
  });

  it('multiplies the track matrix by the movie matrix', () => {
    // Turned a quarter clockwise by the track and again by the movie: half a turn.
    expect(facts({ matrix: MATRICES[5]!, movieMatrix: MATRICES[5]! }).orientation).toBe(2);
    expect(facts({ matrix: MATRICES[5]!, movieMatrix: MATRICES[7]! }).orientation).toBe(0);
    expect(facts({ matrix: MATRICES[1]!, movieMatrix: MATRICES[3]! }).orientation).toBe(2);
  });

  it('reports turns by other angles and scalings as unsupported, and shows the picture as stored', () => {
    for (const matrix of [
      [0.8, 0.6, -0.6, 0.8],
      [2, 0, 0, 2],
      [0, 0, 0, 0],
    ] as const) {
      const found = facts({ matrix });
      expect(found).toMatchObject({ orientation: 0, unsupportedTurn: true, width: 64, height: 48 });
    }
  });

  it('works out the orientation of a matrix and the product of two', () => {
    expect(orientationOfMatrix([0, 1, -1, 0])).toBe(5);
    expect(orientationOfMatrix([0.999, 0.001, 0, 1])).toBe(0);
    expect(multiplyMatrices([0, 1, -1, 0], [0, 1, -1, 0]).map(Math.abs)).toEqual([1, 0, 0, 1]);
    expect(orientationOfMatrix(multiplyMatrices([0, 1, -1, 0], [0, 1, -1, 0]))).toBe(2);
  });
});

describe('video facts of MP4: frame rate', () => {
  it('tells a constant rate from a variable one', () => {
    const steady = facts({ samples: samples(30, 40) }).frameRate!;
    expect(steady).toMatchObject({ average: 25, min: 25, max: 25, variable: false });
    const uneven = Array.from({ length: 20 }, (_, i) => ({
      size: 12,
      duration: i % 2 ? 60 : 20,
      key: i === 0,
    }));
    const variable = facts({ samples: uneven }).frameRate!;
    expect(variable.variable).toBe(true);
    expect(variable.average).toBeCloseTo(25, 5);
    expect(variable.min).toBeCloseTo(1000 / 60, 5);
    expect(variable.max).toBeCloseTo(50, 5);
  });

  it('leaves the last frame out of the extremes, and counts the frames', () => {
    const lastLong = [...samples(9, 40), { size: 12, duration: 400, key: false }];
    const found = facts({ samples: lastLong });
    expect(found.frameRate?.variable).toBe(false);
    expect(found.frames).toBe(10);
  });

  it('counts the frames and the rate of a fragmented file', () => {
    const reader = new VideoReader(makeFragmentedMp4({ samples: samples(11, 33), perFragment: 4 }));
    const movie = openMp4(reader, true);
    const found = mp4VideoFacts(
      reader,
      movie,
      movieTimings(reader, movie, [movie.video!]).get(movie.video!)!,
    )!;
    expect(found.frames).toBe(11);
    expect(found.frameRate?.average).toBeCloseTo(1000 / 33, 5);
    expect(found.frameRate?.variable).toBe(false);
  });

  it('rounds the clock of the file when it decides what is variable', () => {
    const counter = new FrameRateCounter();
    for (const delta of [33, 34, 33, 33, 34, 33, 34, 33, 33]) counter.add(delta);
    expect(counter.result(1000, 2)?.variable).toBe(false);
    const jumpy = new FrameRateCounter();
    for (const delta of [33, 34, 70, 33, 34, 33]) jumpy.add(delta);
    expect(jumpy.result(1000, 2)?.variable).toBe(true);
    expect(new FrameRateCounter().result(1000)).toBeNull();
    // A frame of no length is a frame, but says nothing of the rate.
    const zero = new FrameRateCounter();
    for (const delta of [40, 40, 40, 0]) zero.add(delta);
    expect(zero.frames).toBe(4);
    expect(zero.result(1000)).toMatchObject({ variable: false });
  });
});

describe('video facts of Matroska', () => {
  const read = (options: Parameters<typeof makeWebm>[0]) => {
    const file = openMatroska(new VideoReader(makeWebm(options)), true);
    return matroskaVideoFacts(file.tracks[0]!, null, 4, null);
  };
  const frames = Array.from({ length: 4 }, (_, i) => ({ time: i * 40, key: i === 0, size: 10 }));

  it('reads the codec settings of H.264 and HEVC from the codec private data', () => {
    expect(
      read({
        codecId: 'V_MPEG4/ISO/AVC',
        codecPrivate: avcRecord({ profile: 110, bitDepth: 10 }),
        frames,
      }),
    ).toMatchObject({ codec: 'h264', profileName: 'High 10', bitDepth: 10, chroma: '4:2:0' });
    expect(
      read({ codecId: 'V_MPEGH/ISO/HEVC', codecPrivate: hevcRecord({}), frames }),
    ).toMatchObject({
      codec: 'hevc',
      bitDepth: 10,
    });
    expect(
      read({ codecId: 'V_AV1', codecPrivate: av1Record({ bitDepth: 12 }), frames }),
    ).toMatchObject({
      codec: 'av1',
      bitDepth: 12,
    });
    expect(read({ codecId: 'V_VP8', frames })).toMatchObject({ codec: 'vp8', bitDepth: 8 });
    expect(
      read({ codecId: 'V_VP9', codecPrivate: Uint8Array.of(1, 1, 2, 3, 1, 10), frames }),
    ).toMatchObject({
      codec: 'vp9',
      profile: 2,
      bitDepth: 10,
      level: null,
    });
    expect(read({ codecId: 'V_PRORES', frames }).codec).toBe('prores');
    expect(read({ codecId: 'V_MPEG4/ISO/ASP', frames }).codec).toBe('mpeg4');
  });

  it('reads the colour element, interlacing, transparency, Dolby Vision and the roll', () => {
    const found = read({
      frames,
      colour: { matrix: 9, transfer: 16, primaries: 9, range: 2, bits: 10, horz: 1, vert: 0 },
      interlaced: 1,
      alpha: true,
      dolby: true,
    });
    expect(found).toMatchObject({
      colour: { primaries: 9, transfer: 16, matrix: 9, fullRange: true },
      bitDepth: 10,
      chroma: '4:2:2',
      progressive: false,
      alpha: true,
      dolbyVision: true,
    });
    expect(read({ frames, interlaced: 2 }).progressive).toBe(true);
    expect(read({ frames }).progressive).toBeNull();
    expect(read({ frames }).colour).toBeNull();
  });

  it('turns the picture by the roll of the projection', () => {
    const turned = (roll: number) => read({ frames, width: 1920, height: 1080, roll });
    expect(turned(0)).toMatchObject({ orientation: 0, width: 1920, unsupportedTurn: false });
    expect(turned(90)).toMatchObject({ orientation: 7, width: 1080, height: 1920 });
    expect(turned(-90)).toMatchObject({ orientation: 5, width: 1080 });
    expect(turned(180).orientation).toBe(2);
    expect(turned(270).orientation).toBe(5);
    expect(turned(45)).toMatchObject({ orientation: 0, unsupportedTurn: true, width: 1920 });
  });
});
