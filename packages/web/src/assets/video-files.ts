/**
 * The page's own look at a video of the library, for the studio: whether this computer can decode
 * it (WebCodecs' `isConfigSupported`, asked when the video is chosen, since the main process can
 * only read its container), and its first frame as a thumbnail. Both read the file through its
 * index and `ord://asset/` by range, and decode it as the renderer does (`track-decoder.ts`), so
 * a video that passes here is one the video element can draw.
 */

import type { VideoIndexTrack } from '@ord/core';
import { BROWSER_VIDEO_BACKEND, videoReorder } from '../render/media/video-clip.ts';
import type { MediaFile } from '../render/media/media-file.ts';
import { TrackDecoder } from '../render/media/track-decoder.ts';

/** The video `sha256` opened; a sentence for the user when it cannot be. */
async function openLibraryVideo(
  sha256: string,
): Promise<{ file: MediaFile; video: VideoIndexTrack } | string> {
  let file: MediaFile | null;
  try {
    file = await BROWSER_VIDEO_BACKEND.open(sha256);
  } catch {
    return 'The video could not be read.';
  }
  if (file === null) return 'The video is not in the library.';
  const video = file.header.video;
  if (video === null) {
    file.close();
    return 'The file has no video.';
  }
  return { file, video };
}

/** Why the video `sha256` cannot be shown on this computer; null when it can. */
export async function videoProblem(sha256: string): Promise<string | null> {
  const opened = await openLibraryVideo(sha256);
  if (typeof opened === 'string') return opened;
  try {
    return await BROWSER_VIDEO_BACKEND.unsupported(opened.video);
  } finally {
    opened.file.close();
  }
}

const thumbnails = new Map<string, Promise<ImageBitmap | null>>();

/** The first frame of the video `sha256` (kept once per page); null when it cannot be decoded. */
function firstFrame(sha256: string): Promise<ImageBitmap | null> {
  let pending = thumbnails.get(sha256);
  if (pending === undefined) {
    pending = (async () => {
      const opened = await openLibraryVideo(sha256);
      if (typeof opened === 'string') return null;
      const { file, video } = opened;
      try {
        if (await BROWSER_VIDEO_BACKEND.unsupported(video)) return null;
        let bitmap: Promise<ImageBitmap> | null = null;
        const decoder = new TrackDecoder(
          file.frameSource(),
          videoReorder(video),
          BROWSER_VIDEO_BACKEND.codec(video),
          (_index, frame) => {
            const picture = frame as VideoFrame;
            bitmap = createImageBitmap(picture).finally(() => picture.close());
          },
        );
        try {
          await decoder.decode(0, 1);
          return bitmap === null ? null : await bitmap;
        } finally {
          decoder.close();
        }
      } finally {
        file.close();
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
