/**
 * Inspecting recordings of hours: the layouts of files that long (tens of thousands of movie
 * fragments, a decode time table of hundreds of thousands of runs) are made in code, with samples
 * of a few bytes, and must be read within the budget of the inspection and not of Add file.
 */

import { describe, expect, it } from 'vitest';
import { box, makeFragmentedMp4, makeMp4 } from '../../../test-support/videos.ts';
import type { Mp4Sample } from '../../../test-support/videos.ts';
import { inspectMedia } from '../src/media/inspect.ts';
import { inspectMp4 } from '../src/media/mp4/inspect.ts';
import { readMp4 } from '../src/media/mp4/read.ts';
import { readVideo } from '../src/media/probe.ts';
import { VideoReader } from '../src/media/reader.ts';
import { VideoProblem } from '../src/media/video-info.ts';

const u32 = (value: number) =>
  Uint8Array.of(value >>> 24, (value >> 16) & 255, (value >> 8) & 255, value & 255);

describe('a fragmented recording of two hours', () => {
  // 30,000 fragments of one sample each, 240 ms apart, with sound beside the video.
  const fragments = 30_000;
  const file = makeFragmentedMp4({
    samples: Array.from({ length: fragments }, () => ({ size: 6, duration: 240, key: true })),
    perFragment: 1,
    sound: true,
  });

  it('is inspected once over, in a budget that does not grow with the number of tracks', () => {
    // Twelve boxes or so a fragment for the video and the sound together; four walks of the file
    // (one for each question asked of each track) needed more than five times that.
    const found = inspectMp4(new VideoReader(file, 16 * fragments));
    expect(found.durationMs).toBeCloseTo(7_200_000, -3);
    expect(found.video?.frames).toBe(fragments);
    expect(found.video?.frameRate?.average).toBeCloseTo(1000 / 240, 3);
    expect(found.sounds).toHaveLength(1);
    expect(found.fragmented).toBe(true);
  });

  it("is inspected by inspectMedia, whose budget is the inspection's and not Add file's", () => {
    expect(inspectMedia(file).problem).toBeNull();
    // Add file counts parts in a smaller budget: its reader refuses a file of this many.
    expect(() => readMp4(new VideoReader(file, 100_000), true)).toThrow(/too many parts/);
  });
});

describe('a decode time table of hundreds of thousands of runs', () => {
  // A phone's variable frame rate: the duration changes from frame to frame.
  const count = 200_000;
  const samples: Mp4Sample[] = Array.from({ length: count }, (_, i) => ({
    size: 5,
    duration: i % 2 ? 30 : 10,
    key: i === 0,
  }));
  const file = makeMp4({ samples });

  it('gives the frame rate of a file that Add file refuses for its frames', () => {
    const found = inspectMedia(file);
    expect(found.problem).toBeNull();
    expect(found.video?.frames).toBe(count);
    expect(found.video?.frameRate).toMatchObject({ variable: true });
    expect(found.video?.frameRate?.average).toBeCloseTo(50, 3);
    expect(() => readVideo(file)).toThrow(VideoProblem);
  });
});

describe('a hybrid MP4: full tables, and movie fragments after them', () => {
  const samples: Mp4Sample[] = Array.from({ length: 10 }, (_, i) => ({
    size: 12,
    duration: 40,
    key: i === 0,
  }));
  /** A `moof` and `mdat` with five more samples of track 1, as a recorder that kept its fragments writes. */
  const moreSamples = (): Uint8Array => {
    const flagged = (type: string, flags: number, ...parts: Uint8Array[]) =>
      box(type, u32(flags), ...parts);
    const tfhd = flagged('tfhd', 0x20000, u32(1));
    const trun = flagged(
      'trun',
      0x301,
      u32(5),
      u32(0),
      ...Array.from({ length: 5 }, () => [u32(40), u32(4)]).flat(),
    );
    const moofLength = box('moof', box('mfhd', u32(0), u32(2)), box('traf', tfhd, trun)).length;
    const real = flagged(
      'trun',
      0x301,
      u32(5),
      u32(moofLength + 8),
      ...Array.from({ length: 5 }, () => [u32(40), u32(4)]).flat(),
    );
    return new Uint8Array([
      ...box('moof', box('mfhd', u32(0), u32(2)), box('traf', tfhd, real)),
      ...box('mdat', new Uint8Array(20)),
    ]);
  };
  const file = new Uint8Array([...makeMp4({ samples }), ...moreSamples()]);

  it('is read from its tables: the samples are not counted twice', () => {
    const track = readMp4(new VideoReader(file), true);
    expect(track.sizes).toHaveLength(10);
    const found = inspectMedia(file);
    expect(found.fragmented).toBe(true);
    expect(found.video?.frames).toBe(10);
    expect(found.durationMs).toBe(400);
    expect(found.video?.frameRate?.average).toBeCloseTo(25, 5);
  });
});

describe('a damaged fragmented file whose tracks have the same number', () => {
  it('gives each of them the samples of that number, and none is left with nothing', () => {
    const file = makeFragmentedMp4({
      samples: Array.from({ length: 8 }, () => ({ size: 6, duration: 40, key: true })),
      perFragment: 4,
      sound: true,
    });
    // The sound track's `tkhd` is made to say track 1 too: version and flags, creation and
    // modification times, then the number.
    const at = [...file.keys()].filter(
      (i) => String.fromCharCode(...file.subarray(i, i + 4)) === 'tkhd',
    )[1]!;
    new DataView(file.buffer).setUint32(at + 4 + 12, 1);
    const found = inspectMp4(new VideoReader(file));
    expect(found.video?.frames).toBe(8);
    expect(found.durationMs).toBe(320);
  });
});
