/**
 * Saving a video's thumbnail over IPC: the page draws the PNG and sends its bytes with the name
 * to offer; the main process checks the bytes, shows the save dialog and writes the file. The
 * page never sends or receives a path.
 */

/** The sizes a thumbnail is exported at: the reference size, Full HD and 4K. */
export const THUMBNAIL_SIZES = Object.freeze([
  { width: 1280, height: 720 },
  { width: 1920, height: 1080 },
  { width: 3840, height: 2160 },
] as const);
export type ThumbnailSize = (typeof THUMBNAIL_SIZES)[number];

/** The largest thumbnail file accepted, bytes (a 4K PNG of noise is about 33 MB). */
export const MAX_THUMBNAIL_BYTES = 64 * 1024 * 1024;

/** Longest name the page may offer for the file, characters. */
export const MAX_THUMBNAIL_NAME = 200;

export interface ThumbnailChannels {
  /**
   * Shows the save dialog offering `name` (made safe for a file name, with `.png`) and writes
   * `png` there: a PNG of one of {@link THUMBNAIL_SIZES}, at most {@link MAX_THUMBNAIL_BYTES}
   * (else BAD_REQUEST). The name of the file written and its size, or null when the dialog was
   * cancelled.
   */
  'thumbnail.save': {
    request: { png: ArrayBuffer; name: string };
    response: { fileName: string; bytes: number } | null;
  };
}

/** The names of {@link ThumbnailChannels}; `IPC_CHANNELS` includes them. */
export const THUMBNAIL_IPC_CHANNELS = [
  'thumbnail.save',
] as const satisfies readonly (keyof ThumbnailChannels)[];
