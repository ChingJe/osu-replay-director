/**
 * The page's own look at a video of the library, for the studio: whether this computer can decode
 * it (WebCodecs' `isConfigSupported`, asked when the video is chosen, since the main process can
 * only read its container), and a thumbnail from one of its key frames (`SourceFrames`). Both read
 * the file through its index and `ord://asset/` by range, and decode it as the renderer does
 * (`track-decoder.ts`), so a video that passes here is one the video element can draw.
 */

import { onAssetContentChanged } from '../render/media/asset-content.ts';
import { SourceFrames, openVideo, paintFrame } from '../render/media/source-frames.ts';
import { BROWSER_VIDEO_BACKEND } from '../render/media/video-clip.ts';

/** Why the video `sha256` cannot be shown on this computer; null when it can. */
export async function videoProblem(sha256: string): Promise<string | null> {
  const opened = await openVideo(BROWSER_VIDEO_BACKEND, sha256);
  if (typeof opened !== 'string') {
    opened.file.close();
    return null;
  }
  return opened;
}

/** How tall a thumbnail is made, pixels: for the largest places it is shown at, on a screen of twice the pixels. */
const THUMBNAIL_HEIGHT = 108;

/** How far into a video its thumbnail is taken at most, ms (past a black start, and not far in a long recording). */
const THUMBNAIL_AT_MAX = 20_000;

/** Thumbnails already made, by file: the picture of the key frame about a third of the way in. */
const thumbnails = new Map<string, Promise<HTMLCanvasElement | null>>();

// A linked file's key stays when its original is replaced: its thumbnail is made again.
onAssetContentChanged((key) => thumbnails.delete(key));

/** The thumbnails are made one at a time, so that a long list does not open every video at once. */
let queue: Promise<unknown> = Promise.resolve();

/** The thumbnail of the video `sha256` (kept once per page), upright; null when it cannot be decoded. */
function thumbnailOf(sha256: string): Promise<HTMLCanvasElement | null> {
  let pending = thumbnails.get(sha256);
  if (pending === undefined) {
    const make = async (): Promise<HTMLCanvasElement | null> => {
      const frames = await SourceFrames.open(sha256);
      if (typeof frames === 'string') return null;
      try {
        const frame = await frames.keyFrameAt(
          Math.min(frames.durationMs * 0.3, THUMBNAIL_AT_MAX),
          THUMBNAIL_HEIGHT,
        );
        const canvas = document.createElement('canvas');
        paintFrame(canvas, frame);
        return canvas;
      } finally {
        frames.close();
      }
    };
    pending = queue.then(make).catch(() => null);
    queue = pending;
    thumbnails.set(sha256, pending);
  }
  return pending;
}

/** A canvas showing the thumbnail of the video `sha256` once it is made. */
export function videoThumbnail(sha256: string): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.className = 'studio-file__video';
  canvas.dataset.thumb = 'loading';
  void thumbnailOf(sha256).then((made) => {
    if (made === null) {
      canvas.dataset.thumb = 'failed';
      return;
    }
    canvas.width = made.width;
    canvas.height = made.height;
    canvas.getContext('2d')?.drawImage(made, 0, 0);
    canvas.dataset.thumb = 'ready';
  });
  return canvas;
}
