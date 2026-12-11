/**
 * What the end-to-end tests ask of how media files are read, exposed as `window.__ordTestMedia`:
 * the pixels of the frames of a video decoded the way the studio decodes it (through the file's
 * index and byte ranges), and the windows of a sound track. It only exists in builds made with
 * `ORD_TEST_HOOKS=1` (see `vite.config.ts`); in other builds the code below is removed as dead code.
 */

import { toBase64 } from '@ord/core';
import { libraryPictures } from '../../library/library-pictures.ts';
import { windowAssetMedia } from './asset-media.ts';
import { heldBytes } from './byte-blocks.ts';
import { hashBytes } from './hash-bytes.ts';
import { mediaMemory } from './media-memory.ts';
import { MediaFile } from './media-file.ts';
import { SoundWindows, audioDecoderConfig, soundProblem } from './sound-windows.ts';
import { TrackDecoder } from './track-decoder.ts';
import { BROWSER_VIDEO_BACKEND, videoReorder } from './video-clip.ts';
import { windowCache } from './window-cache.ts';

/** A hash of the pixels of a decoded frame. */
function hashFrame(frame: VideoFrame): string {
  const canvas = new OffscreenCanvas(frame.displayWidth, frame.displayHeight);
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.drawImage(frame, 0, 0);
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
  return hashBytes(new Uint8Array(pixels.data.buffer));
}

/**
 * The hash of the pixels of each frame of the library video `sha256` (by its place in
 * presentation order), decoded in `order` one frame at a time (every frame in order when null).
 */
async function frameHashes(sha256: string, order: readonly number[] | null): Promise<string[]> {
  const file = await MediaFile.open(sha256);
  if (file?.header.video == null) throw new Error('No such video.');
  const video = file.header.video;
  const hashes: string[] = new Array<string>(video.frames).fill('');
  const decoder = new TrackDecoder(
    file.frameSource(),
    videoReorder(video),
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
  const windows = new SoundWindows(file, track);
  try {
    const found = await windows.window(w);
    if (found === null) return null;
    return {
      first: found.first,
      length: found.channels[0]?.length ?? 0,
      channels: found.channels.map((c) =>
        toBase64(new Uint8Array(c.buffer, c.byteOffset, c.byteLength)),
      ),
    };
  } finally {
    windows.close();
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

/** The media memory limit and what the caches under it hold now, and the library pictures' budget. */
function memory() {
  const media = windowAssetMedia();
  return {
    limit: mediaMemory.limit,
    frames: media.frameBytes,
    blocks: heldBytes(),
    windows: windowCache.bytes,
    decoders: media.decoderBytes,
    openDecoders: media.openDecoders,
    pictureLimit: libraryPictures.limitBytes,
  };
}

/** Closes the video decoders not decoding now, at once; how many were closed. */
function releaseDecoders(): number {
  return windowAssetMedia().releaseDecoders(0);
}

/** Exposes the hook. Does nothing outside test builds. */
export function installMediaHook(): void {
  if (!__ORD_TEST_HOOKS__) return;
  window.__ordTestMedia = {
    frameHashes,
    soundWindow,
    soundWhole,
    soundSupport,
    memory,
    releaseDecoders,
  };
}
