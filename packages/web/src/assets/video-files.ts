/**
 * The page's own look at a video of the library, for the studio: whether this computer can decode
 * it (WebCodecs' `isConfigSupported`, asked when the video is chosen, since the main process can
 * only read its container), and its first frame as a thumbnail. Both read the file once through
 * `ord://asset/` and decode it as the renderer does (`track-decoder.ts`), so a video that passes
 * here is one the video element can draw.
 */

import { VideoProblem, readVideo } from '@ord/core';
import type { VideoTrack } from '@ord/core';
import { BROWSER_VIDEO_BACKEND } from '../render/media/video-clip.ts';
import { TrackDecoder } from '../render/media/track-decoder.ts';

/** The video `sha256` read by its container; a sentence for the user when it cannot be. */
async function readLibraryVideo(
  sha256: string,
): Promise<{ track: VideoTrack; bytes: Uint8Array } | string> {
  const bytes = await BROWSER_VIDEO_BACKEND.fetch(sha256);
  if (bytes === null) return 'The video is not in the library.';
  try {
    return { track: readVideo(bytes), bytes };
  } catch (error) {
    if (error instanceof VideoProblem) return error.message;
    throw error;
  }
}

/** Why the video `sha256` cannot be shown on this computer; null when it can. */
export async function videoProblem(sha256: string): Promise<string | null> {
  const read = await readLibraryVideo(sha256);
  if (typeof read === 'string') return read;
  return BROWSER_VIDEO_BACKEND.unsupported(read.track);
}

const thumbnails = new Map<string, Promise<ImageBitmap | null>>();

/** The first frame of the video `sha256` (kept once per page); null when it cannot be decoded. */
function firstFrame(sha256: string): Promise<ImageBitmap | null> {
  let pending = thumbnails.get(sha256);
  if (pending === undefined) {
    pending = (async () => {
      const read = await readLibraryVideo(sha256);
      if (typeof read === 'string' || (await BROWSER_VIDEO_BACKEND.unsupported(read.track))) {
        return null;
      }
      let bitmap: Promise<ImageBitmap> | null = null;
      const decoder = new TrackDecoder(
        read.track,
        read.bytes,
        BROWSER_VIDEO_BACKEND.codec(read.track),
        (_index, frame) => {
          const video = frame as VideoFrame;
          bitmap = createImageBitmap(video).finally(() => video.close());
        },
      );
      try {
        await decoder.decode(0, 1);
        return bitmap === null ? null : await bitmap;
      } finally {
        decoder.close();
      }
    })().catch(() => null);
    thumbnails.set(sha256, pending);
  }
  return pending;
}

/** A canvas showing the first frame of the video `sha256` once it is decoded. */
export function videoThumbnail(sha256: string): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.className = 'studio-file__video';
  canvas.dataset.thumb = 'loading';
  void firstFrame(sha256).then((bitmap) => {
    if (bitmap === null) {
      canvas.dataset.thumb = 'failed';
      return;
    }
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0);
    canvas.dataset.thumb = 'ready';
  });
  return canvas;
}
