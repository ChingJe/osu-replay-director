/**
 * A thumbnail as a PNG file: drawn again at the size chosen (not scaled from the editor's
 * canvas) on an offscreen canvas kept in memory: the style's picture by the style pack's
 * renderer at that size, the layers on top by Canvas 2D. The same design, data and pictures give
 * the same bytes each time (on the same computer and version).
 */

import { THUMBNAIL_FRAME } from '@ord/core';
import type { ThumbnailSize } from '@ord/core';
import type { ThumbnailLack } from '../export-ui/youtube-row.ts';
import { call } from '../ipc.ts';
import { windowModIcons } from '../render/media/mod-icon-store.ts';
import { renderThumbnail } from './render.ts';
import type { ThumbnailScene } from './render.ts';
import { DATA_UNREAD, PICTURE_UNREAD } from './thumbnail-sources.ts';

/** The largest thumbnail file YouTube accepts, bytes. */
const YOUTUBE_THUMBNAIL_BYTES = 2 * 1024 * 1024;

const LACKING: Readonly<Record<ThumbnailLack, string>> = {
  values: `${DATA_UNREAD} the thumbnail lacks its values.`,
  pictures: PICTURE_UNREAD,
};

export async function thumbnailPng(
  scene: ThumbnailScene,
  size: ThumbnailSize,
): Promise<Uint8Array<ArrayBuffer>> {
  const canvas = new OffscreenCanvas(size.width, size.height);
  // Read back often: the browser keeps it in memory rather than on the graphics card.
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (context === null) throw new Error('The thumbnail cannot be drawn here.');
  // Strict: a style that cannot be drawn is an error, not a file of the layers on black.
  const scale = size.width / THUMBNAIL_FRAME.width;
  // The skin's icons are kept for as long as the picture is drawn from them.
  const { skinId } = scene.design;
  const release = skinId === undefined ? null : windowModIcons().hold(skinId);
  try {
    if ((await renderThumbnail(context, scene, scale, null, () => true, true)) === null) {
      throw new Error('The thumbnail cannot be drawn here.');
    }
  } finally {
    release?.();
  }
  const blob = await canvas.convertToBlob({ type: 'image/png' });
  return new Uint8Array(await blob.arrayBuffer());
}

/**
 * Draws `scene` at `size` and saves it where the user chooses (the main process's save dialog);
 * resolves to what to tell the user, or null when the dialog was cancelled.
 */
export async function exportThumbnail(
  scene: ThumbnailScene,
  size: ThumbnailSize,
  lacking: ThumbnailLack | null,
): Promise<{ told: string; kind: 'success' | 'warning' } | null> {
  const png = await thumbnailPng(scene, size);
  const { player, title, diff } = scene.data.values;
  const name = `${player || 'Thumbnail'} - ${title ?? ''} [${diff ?? ''}] thumbnail ${size.width}x${size.height}`;
  const saved = await call('thumbnail.save', { png: png.buffer, name });
  if (saved === null) return null;
  const over = saved.bytes > YOUTUBE_THUMBNAIL_BYTES;
  const told =
    `Saved ${saved.fileName} · ${formatFileSize(saved.bytes)}` +
    (over ? ' — over YouTube’s 2 MB limit for thumbnails; export 1280 × 720 to upload it' : '');
  return {
    told: lacking === null ? told : `${told}. ${LACKING[lacking]}`,
    kind: over || lacking !== null ? 'warning' : 'success',
  };
}

/** `1.4 MB`, `640 KB`. */
function formatFileSize(bytes: number): string {
  const megabytes = bytes / (1024 * 1024);
  return megabytes >= 1
    ? `${megabytes.toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
