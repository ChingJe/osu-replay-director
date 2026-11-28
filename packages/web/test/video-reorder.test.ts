/**
 * How an H.264 stream's reordering reaches the decoder: the configuration WebCodecs is given
 * carries the patched SPS, and every sample that holds an SPS is fed with it patched (a sample
 * without one as it is).
 */
import { describe, expect, it } from 'vitest';
import { toBase64 } from '@ord/core';
import type { VideoIndexTrack } from '@ord/core';
import type { VideoTrack } from '../../core/src/media/video-info.ts';
import { PPS, buildAvcC, buildSps } from '../../../test-support/h264-sps.ts';
import { wholeFileSource } from './whole-file-source.ts';
import { TrackDecoder } from '../src/render/media/track-decoder.ts';
import type { CodecFactory, DecodedFrame } from '../src/render/media/track-decoder.ts';
import { videoDecoderConfig, videoReorder } from '../src/render/media/video-clip.ts';
import { nextTurn } from '../../../test-support/timing.ts';

const SPS = buildSps();
const IDR = Uint8Array.of(0x65, 1, 2, 3);
const SLICE = Uint8Array.of(0x41, 9, 9);

function sampleOf(...nals: Uint8Array[]): Uint8Array {
  return Uint8Array.from(nals.flatMap((nal) => [0, 0, 0, nal.length, ...nal]));
}

/**
 * Eight samples in two groups, decoded I P B B and shown I B B P: the first group's key frame
 * holds the SPS and PPS, its third sample repeats the SPS before a slice that is not an IDR
 * picture, the second group's key frame has no parameter sets.
 */
function trackAndBytes(h264 = true): {
  track: VideoTrack;
  video: VideoIndexTrack;
  bytes: Uint8Array;
} {
  const samples = [
    sampleOf(SPS, PPS, IDR),
    sampleOf(SLICE),
    sampleOf(SPS, SLICE),
    sampleOf(SLICE),
    sampleOf(IDR),
    sampleOf(SLICE),
    sampleOf(SLICE),
    sampleOf(SLICE),
  ];
  const count = samples.length;
  const offsets = new Float64Array(count);
  const sizes = new Uint32Array(count);
  let at = 0;
  samples.forEach((sample, i) => {
    offsets[i] = at;
    sizes[i] = sample.length;
    at += sample.length;
  });
  const keys = new Uint8Array(count);
  keys[0] = 1;
  keys[4] = 1;
  const track: VideoTrack = {
    info: {
      type: 'mp4',
      codec: h264 ? 'h264' : 'vp9',
      codecString: 'avc1.64002a',
      width: 1920,
      height: 1080,
      durationMs: 800,
      frames: count,
      keyFrames: 2,
      audio: null,
    },
    description: buildAvcC([SPS]),
    offsets,
    sizes,
    times: new Float64Array(count),
    keys,
    order: Uint32Array.of(0, 3, 2, 1, 4, 7, 6, 5),
    presented: Float64Array.from({ length: count }, (_, i) => i * 100_000),
    durationUs: 800_000,
  };
  const bytes = new Uint8Array(at);
  for (const [i, sample] of samples.entries()) bytes.set(sample, offsets[i]!);
  // Two frames are shown before the frame decoded before them.
  const video: VideoIndexTrack = {
    codec: h264 ? 'h264' : 'vp9',
    codecString: 'avc1.64002a',
    description: toBase64(buildAvcC([SPS])),
    reorderDepth: 2,
    codedWidth: 1920,
    codedHeight: 1080,
    width: 1920,
    height: 1080,
    orientation: 0,
    durationUs: 800_000,
    frames: count,
    pages: [],
  };
  return { track, video, bytes };
}

describe('videoDecoderConfig', () => {
  it('gives the decoder the record with the reordering declared', () => {
    const { track, video } = trackAndBytes();
    const config = videoDecoderConfig(video);
    const declared = videoReorder(video)!;
    expect(declared).not.toBeNull();
    expect(config.description).toEqual(declared.description);
    expect(config.description).not.toEqual(track.description);
    expect(config.hardwareAcceleration).toBe('prefer-software');
  });

  it('gives the record as it is when there is nothing to declare', () => {
    const { track, video } = trackAndBytes(false);
    expect(videoDecoderConfig(video).description).toEqual(track.description);
  });
});

describe('TrackDecoder feeding', () => {
  it('declares the reordering in every sample that holds an SPS, and only there', async () => {
    const { track, video, bytes } = trackAndBytes();
    const declared = videoReorder(video)!;
    const fed: { type: string; timestamp: number; data: Uint8Array }[] = [];
    const factory: CodecFactory = ({ output }) => ({
      decodeQueueSize: 0,
      configure: () => undefined,
      decode: (chunk) => {
        fed.push({ ...chunk, data: chunk.data.slice() });
        const frame: DecodedFrame = { timestamp: chunk.timestamp, close: () => undefined };
        // Out a moment later, as a decoder's frames are: the decoder is waiting for one by then.
        setTimeout(() => output(frame), 0);
      },
      flush: () => nextTurn(),
      reset: () => undefined,
      close: () => undefined,
    });
    const decoder = new TrackDecoder(wholeFileSource(track, bytes), declared, factory, (_, frame) =>
      frame.close(),
    );
    // Frame 1 is the fourth sample: the first group is fed up to it.
    await decoder.decode(1, 1);
    const raw = (sample: number): Uint8Array => {
      const at = track.offsets[sample]!;
      return bytes.slice(at, at + track.sizes[sample]!);
    };
    expect(fed.slice(0, 4).map((chunk) => chunk.type)).toEqual(['key', 'delta', 'delta', 'delta']);
    // The key frame's and the repeated SPS are patched; the others are the file's bytes.
    expect(fed[0]!.data).toEqual(declared.sample(raw(0)));
    expect(fed[0]!.data).not.toEqual(raw(0));
    expect(fed[2]!.data).toEqual(declared.sample(raw(2)));
    expect(fed[2]!.data).not.toEqual(raw(2));
    expect(fed[1]!.data).toEqual(raw(1));
    expect(fed[3]!.data).toEqual(raw(3));
    decoder.close();
  });

  it('feeds the file’s bytes when there is nothing to declare', async () => {
    const { track, video, bytes } = trackAndBytes(false);
    const fed: Uint8Array[] = [];
    const factory: CodecFactory = ({ output }) => ({
      decodeQueueSize: 0,
      configure: () => undefined,
      decode: (chunk) => {
        fed.push(chunk.data.slice());
        setTimeout(() => output({ timestamp: chunk.timestamp, close: () => undefined }), 0);
      },
      flush: () => nextTurn(),
      reset: () => undefined,
      close: () => undefined,
    });
    const decoder = new TrackDecoder(
      wholeFileSource(track, bytes),
      videoReorder(video),
      factory,
      (_, frame) => frame.close(),
    );
    await decoder.decode(1, 1);
    expect(fed[0]).toEqual(bytes.slice(track.offsets[0]!, track.offsets[0]! + track.sizes[0]!));
    decoder.close();
  });
});
