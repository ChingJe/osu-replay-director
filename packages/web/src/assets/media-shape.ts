/**
 * The size of a picture or video of the library, and what a video holds (its length, how many
 * sound tracks it has): a picture is read once through `ord://asset/` by the reader that draws it,
 * a video from its media index. The studio asks when a file is put on the time line, to give its
 * element a box of the file's proportions and a video's clip the video's length.
 */

import { VIDEO_TYPES, probeImage } from '@ord/core';
import type { AssetType } from '@ord/core';
import { assetBytes } from '../render/media/asset-bytes.ts';
import { onAssetContentChanged } from '../render/media/asset-content.ts';
import { MediaFile } from '../render/media/media-file.ts';

/** What the file is made of. */
export interface MediaShape {
  /** Its size, pixels (a picture, or the frames of a video, turned upright). */
  readonly width: number;
  readonly height: number;
  /** How long a video plays, ms; null for a picture. */
  readonly durationMs: number | null;
  /** How many sound tracks a video has; 0 for a picture. */
  readonly soundTracks: number;
}

const shapes = new Map<string, Promise<MediaShape | null>>();
/** The shapes that have been read, for callers that cannot wait (a menu being drawn). */
const readShapes = new Map<string, MediaShape>();

// A linked file's key stays when its original is replaced: its shape is read again.
onAssetContentChanged((key) => {
  shapes.delete(key);
  readShapes.delete(key);
});

/** Reads the picture or video `sha256` of kind `type`; null when it cannot be read. */
async function read(sha256: string, type: AssetType): Promise<MediaShape | null> {
  if ((VIDEO_TYPES as readonly string[]).includes(type)) {
    const file = await MediaFile.open(sha256);
    if (file === null) return null;
    try {
      const { video, sounds } = file.header;
      if (video === null) return null;
      return {
        width: video.width,
        height: video.height,
        durationMs: video.durationUs / 1000,
        soundTracks: sounds.length,
      };
    } finally {
      file.close();
    }
  }
  const bytes = await assetBytes(sha256);
  if (bytes === null) return null;
  const probe = probeImage(bytes);
  if (!probe.ok) return null;
  return { width: probe.info.width, height: probe.info.height, durationMs: null, soundTracks: 0 };
}

/**
 * What the picture or video `sha256` of kind `type` is made of (kept once per page); null when it
 * cannot be read, in which case the caller falls back to the defaults.
 */
export function mediaShape(sha256: string, type: AssetType): Promise<MediaShape | null> {
  let pending = shapes.get(sha256);
  if (pending === undefined) {
    pending = read(sha256, type)
      .catch(() => null)
      .then((shape) => {
        // Not kept when it could not be read: the file may be there next time.
        if (shape === null) shapes.delete(sha256);
        else readShapes.set(sha256, shape);
        return shape;
      });
    shapes.set(sha256, pending);
  }
  return pending;
}

/** What {@link mediaShape} has read of the file `sha256` so far; null when it has not (yet). */
export function knownShape(sha256: string): MediaShape | null {
  return readShapes.get(sha256) ?? null;
}
