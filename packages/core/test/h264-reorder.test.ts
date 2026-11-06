/**
 * Declaring an H.264 stream's reordering: the SPS units of the configuration record (and of the
 * samples) are rewritten to say how many frames a decoder holds back, and ffmpeg's own header
 * reader, which is not ours, reads back what was written and finds everything else unchanged.
 */

import { describe, expect, it } from 'vitest';
import { describeWithFfmpeg } from '../../../test-support/ffmpeg.ts';
import { PPS, buildAvcC, buildSps, traceHeaders } from '../../../test-support/h264-sps.ts';
import type { SpsOptions } from '../../../test-support/h264-sps.ts';
import { declareReorder } from '../src/video/h264-reorder.ts';
import type { VideoTrack } from '../src/video/video-info.ts';

/** I P B B pictures in groups of four, shown in the order 0 2 3 1 (decode) → 0 1 2 3 (shown). */
const IPBB = [0, 3, 2, 1, 4, 7, 6, 5];
/** I P B, shown 0 2 1 in decode order. */
const IPB = [0, 2, 1, 3, 5, 4];
const NO_B = [0, 1, 2, 3];

/** A track of `order` (presentation order: the samples in the order they are shown). */
function trackOf(
  description: Uint8Array | null,
  order: readonly number[],
  codec: VideoTrack['info']['codec'] = 'h264',
): VideoTrack {
  const count = order.length;
  return {
    info: {
      type: 'mp4',
      codec,
      codecString: 'avc1.64002a',
      width: 1920,
      height: 1080,
      durationMs: count * 16,
      frames: count,
      keyFrames: 1,
      audio: null,
    },
    description,
    offsets: new Float64Array(count),
    sizes: new Uint32Array(count),
    times: new Float64Array(count),
    keys: new Uint8Array(count),
    order: Uint32Array.from(order),
    presented: new Float64Array(count),
    durationUs: count * 16_000,
  };
}

/** The first SPS unit of an `avcC` record. */
function firstSps(record: Uint8Array): Uint8Array {
  const length = (record[6]! << 8) | record[7]!;
  return record.subarray(8, 8 + length);
}

/** Syntax elements the declaration changes (everything else must read back the same). */
const CHANGED = new Set([
  'vui_parameters_present_flag',
  'bitstream_restriction_flag',
  'motion_vectors_over_pic_boundaries_flag',
  'max_bytes_per_pic_denom',
  'max_bits_per_mb_denom',
  'log2_max_mv_length_horizontal',
  'log2_max_mv_length_vertical',
  'max_num_reorder_frames',
  'max_dec_frame_buffering',
  'rbsp_stop_one_bit',
  'rbsp_alignment_zero_bit',
]);

/** Declares the reordering of a stream whose SPS is `options` and checks it with ffmpeg. */
function declared(
  options: SpsOptions,
  order: readonly number[],
): { before: Map<string, number[]>; after: Map<string, number[]> } {
  const sps = buildSps(options);
  const record = buildAvcC([sps]);
  const made = declareReorder(trackOf(record, order));
  expect(made).not.toBeNull();
  const before = traceHeaders([sps, PPS]);
  const after = traceHeaders([firstSps(made!.description), PPS]);
  for (const [name, values] of before) {
    if (!CHANGED.has(name)) expect(after.get(name), name).toEqual(values);
  }
  return { before, after };
}

describe('declareReorder without ffmpeg', () => {
  it('declares nothing for a stream that is not H.264 or has no B-frames', () => {
    const record = buildAvcC([buildSps()]);
    expect(declareReorder(trackOf(record, NO_B))).toBeNull();
    expect(declareReorder(trackOf(record, IPBB, 'vp9'))).toBeNull();
    expect(declareReorder(trackOf(null, IPBB))).toBeNull();
  });

  it('leaves an SPS that has its own word, and one it cannot read', () => {
    const own = buildSps({ vui: { restriction: { reorder: 1, buffering: 4 } } });
    expect(declareReorder(trackOf(buildAvcC([own]), IPBB))).toBeNull();
    expect(declareReorder(trackOf(buildAvcC([buildSps().subarray(0, 6)]), IPBB))).toBeNull();
    expect(declareReorder(trackOf(Uint8Array.of(1, 100, 0, 42), IPBB))).toBeNull();
  });

  it('answers the same for the same track', () => {
    const track = trackOf(buildAvcC([buildSps()]), IPBB);
    expect(declareReorder(track)).toBe(declareReorder(track));
  });

  it('keeps the rest of the record, and patches the SPS of a sample that has one', () => {
    const tail = [0xfd, 0xf8, 0xf8, 0x00];
    const sps = buildSps();
    const track = trackOf(buildAvcC([sps], [PPS], tail), IPBB);
    const made = declareReorder(track)!;
    const record = made.description;
    expect([...record.subarray(0, 6)]).toEqual([1, 100, 0, 42, 0xff, 0xe1]);
    expect([...record.subarray(record.length - tail.length)]).toEqual(tail);
    const patched = firstSps(record);
    expect(patched.length).toBeGreaterThan(sps.length);
    const pps = record.subarray(8 + patched.length, record.length - tail.length);
    expect([...pps]).toEqual([1, 0, PPS.length, ...PPS]);

    // A key frame's sample: SPS, PPS, a slice (lengths of four bytes).
    const slice = Uint8Array.of(0x65, 1, 2, 3, 4, 5);
    const sample = (...nals: Uint8Array[]): Uint8Array =>
      Uint8Array.from(nals.flatMap((nal) => [0, 0, nal.length >> 8, nal.length & 0xff, ...nal]));
    const given = sample(sps, PPS, slice);
    const out = made.sample(given);
    expect(out).toEqual(sample(patched, PPS, slice));
    const plain = sample(slice);
    expect(made.sample(plain)).toBe(plain);
  });
});

describeWithFfmpeg('declareReorder against ffmpeg', () => {
  it('adds a VUI to an SPS without one', () => {
    const { after } = declared({}, IPBB);
    expect(after.get('vui_parameters_present_flag')).toEqual([1]);
    expect(after.get('bitstream_restriction_flag')).toEqual([1]);
    expect(after.get('max_num_reorder_frames')).toEqual([2]);
    // The decoded picture buffer of level 4.2 at 1920x1080: four frames.
    expect(after.get('max_dec_frame_buffering')).toEqual([4]);
  });

  it('counts the frames held back: one for I P B, two for I P B B', () => {
    expect(declared({}, IPB).after.get('max_num_reorder_frames')).toEqual([1]);
    expect(declared({}, IPBB).after.get('max_num_reorder_frames')).toEqual([2]);
  });

  it('adds the restriction to a VUI that has the other parts', () => {
    const { before, after } = declared(
      {
        vui: {
          aspect: 255,
          signal: { fullRange: false, colour: [1, 1, 1] },
          chromaLocation: true,
          timing: { unitsInTick: 1, timeScale: 120 },
          picStruct: true,
        },
      },
      IPBB,
    );
    expect(before.get('bitstream_restriction_flag')).toEqual([0]);
    expect(after.get('bitstream_restriction_flag')).toEqual([1]);
    expect(after.get('max_num_reorder_frames')).toEqual([2]);
    expect(after.get('num_units_in_tick')).toEqual([1]);
  });

  it('reads through the HRD parameters of a VUI', () => {
    const { after } = declared(
      { vui: { aspect: 1, hrd: 2, timing: { unitsInTick: 1001, timeScale: 60_000 } } },
      IPBB,
    );
    expect(after.get('bitstream_restriction_flag')).toEqual([1]);
    expect(after.get('max_num_reorder_frames')).toEqual([2]);
  });

  it('reads through scaling lists, a picture order count cycle, fields and cropping', () => {
    const { after } = declared(
      {
        profile: 100,
        scalingLists: 8,
        pocType: 1,
        frameMbsOnly: false,
        cropping: true,
        widthMbs: 45,
        heightMapUnits: 18,
        level: 30,
      },
      IPBB,
    );
    expect(after.get('max_num_reorder_frames')).toEqual([2]);
    // Level 3.0 holds 8100 macroblocks: 45 x 36 = 1620 of them make five frames.
    expect(after.get('max_dec_frame_buffering')).toEqual([5]);
  });

  it('reads a baseline profile SPS (without the high profile fields)', () => {
    const { after } = declared({ profile: 66, level: 31, widthMbs: 80, heightMapUnits: 45 }, IPB);
    expect(after.get('max_num_reorder_frames')).toEqual([1]);
    expect(after.get('max_dec_frame_buffering')).toEqual([5]);
  });

  it('keeps emulation prevention in what it reads and writes', () => {
    // A tick count of one is three zero bytes and a one: the SPS has to escape them.
    const sps = buildSps({ vui: { timing: { unitsInTick: 0x100, timeScale: 1 } } });
    expect(sps.join(',')).toContain('0,0,3');
    const { after } = declared({ vui: { timing: { unitsInTick: 0x100, timeScale: 1 } } }, IPBB);
    expect(after.get('time_scale')).toEqual([1]);
    expect(after.get('max_num_reorder_frames')).toEqual([2]);
  });
});
