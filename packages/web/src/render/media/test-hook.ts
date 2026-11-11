/**
 * What the end-to-end tests ask of how media files are read, exposed as `window.__ordTestMedia`:
 * the pixels of the frames of a video decoded by the way the studio decodes it (through the
 * file's index and byte ranges) and by the way videos were decoded before that (the whole file
 * in memory, `readVideo`'s table). It only exists in builds
 * made with `ORD_TEST_HOOKS=1` (see `vite.config.ts`); in other builds the code below is removed
 * as dead code, the former way of reading with it.
 */

import { declareReorder, decodeStarts, readVideo } from '@ord/core';
import type { VideoTrack } from '@ord/core';
import { toBase64 } from '@ord/core';
import { assetBytes } from './asset-bytes.ts';
import { hashBytes } from './hash-bytes.ts';
import { MediaFile } from './media-file.ts';
import { SoundWindows, audioDecoderConfig, soundProblem } from './sound-windows.ts';
import { TrackDecoder } from './track-decoder.ts';
import type { FrameSource } from './track-decoder.ts';
import { BROWSER_VIDEO_BACKEND, videoReorder } from './video-clip.ts';

/**
 * The table of a whole video in memory (`readVideo`) as the decoder's source: how every video
 * was read before the index.
 * @internal Only the end-to-end hook and the unit tests read videos this way.
 */
export function wholeFileSource(track: VideoTrack, bytes: Uint8Array): FrameSource {
  const starts = decodeStarts(track, bytes);
  const presentationOf = new Uint32Array(track.order.length);
  track.order.forEach((sample, index) => {
    presentationOf[sample] = index;
  });
  const count = starts.length;
  return {
    frames: count,
    decodeIndexOf: async (presentation) => track.order[presentation]!,
    startsAround: async (sample) => {
      let before = sample;
      while (before > 0 && starts[before] !== 1) before--;
      let after = sample + 1;
      while (after < count && starts[after] !== 1) after++;
      return { before, after };
    },
    samples: async (from, to) =>
      Array.from({ length: to - from }, (_, i) => {
        const sample = from + i;
        const at = track.offsets[sample]!;
        return {
          start: starts[sample] === 1,
          presentation: presentationOf[sample]!,
          data: bytes.subarray(at, at + track.sizes[sample]!),
        };
      }),
  };
}

/** A hash of the pixels of a decoded frame. */
function hashFrame(frame: VideoFrame): string {
  const canvas = new OffscreenCanvas(frame.displayWidth, frame.displayHeight);
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.drawImage(frame, 0, 0);
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
  return hashBytes(new Uint8Array(pixels.data.buffer));
}

/**
 * The hash of the pixels of each frame of the video `sha256` (by its place in presentation
 * order), decoded in `order` one frame at a time: through the index (`way: 'index'`) or from
 * the whole file (`'whole'`).
 */
async function frameHashes(
  sha256: string,
  way: 'index' | 'whole',
  order: readonly number[] | null,
): Promise<string[]> {
  const file = await MediaFile.open(sha256);
  if (file?.header.video == null) throw new Error('No such video.');
  const video = file.header.video;
  let source: FrameSource;
  let reorder: ReturnType<typeof videoReorder>;
  if (way === 'index') {
    source = file.frameSource();
    reorder = videoReorder(video);
  } else {
    const bytes = await assetBytes(sha256);
    const track = readVideo(bytes!);
    source = wholeFileSource(track, bytes!);
    reorder = declareReorder(track);
  }
  const hashes: string[] = new Array<string>(video.frames).fill('');
  const decoder = new TrackDecoder(
    source,
    reorder,
    BROWSER_VIDEO_BACKEND.codec(video),
    (index, frame) => {
      hashes[index] = hashFrame(frame as VideoFrame);
      (frame as VideoFrame).close();
    },
  );
  try {
    for (const index of order ?? Array.from({ length: video.frames }, (_, i) => i)) {
      await decoder.decode(index, 1);
    }
  } finally {
    decoder.close();
    file.close();
  }
  return hashes;
}

/** Window `w` of sound track `track` of the file `sha256`: its first sample on the track's clock, its length, and each channel's samples as base64 of 32-bit floats. */
async function soundWindow(sha256: string, track: number, w: number) {
  const file = await MediaFile.open(sha256);
  if (file === null) throw new Error('No such file.');
  try {
    const found = await new SoundWindows(file, track).window(w);
    if (found === null) return null;
    return {
      first: found.first,
      length: found.channels[0]?.length ?? 0,
      channels: found.channels.map((c) =>
        toBase64(new Uint8Array(c.buffer, c.byteOffset, c.byteLength)),
      ),
    };
  } finally {
    file.close();
  }
}

/** The whole of sound track `track` of the file `sha256`, decoded in one go (one decoder from the first packet), as base64 of the first channel's 32-bit floats and its first sample on the track's clock. */
async function soundWhole(sha256: string, track: number) {
  const file = await MediaFile.open(sha256);
  if (file === null) throw new Error('No such file.');
  try {
    const windows = new SoundWindows(file, track);
    const start = windows.firstFrame;
    const found = await windows.range(start, start, windows.endFrame);
    const samples = found.channels[0]!;
    return {
      first: start,
      channel: toBase64(new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength)),
    };
  } finally {
    file.close();
  }
}

/** Whether this computer's decoder takes sound track `track` of the file `sha256` as its index describes it, and the settings it was asked. */
async function soundSupport(sha256: string, track: number) {
  const file = await MediaFile.open(sha256);
  if (file === null) throw new Error('No such file.');
  try {
    const sound = file.header.sounds[track]!;
    return {
      codec: sound.codecString,
      problem: await soundProblem(sound),
      config: { ...audioDecoderConfig(sound), description: sound.description },
    };
  } finally {
    file.close();
  }
}

/** Exposes the hook. Does nothing outside test builds. */
export function installMediaHook(): void {
  if (!__ORD_TEST_HOOKS__) return;
  window.__ordTestMedia = { frameHashes, soundWindow, soundWhole, soundSupport };
}
