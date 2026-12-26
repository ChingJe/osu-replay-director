/**
 * The pixel size of the pictures a player's own avatar or cover can be (the library's files),
 * read from the file's own bytes through the asset protocol: the framing of a picture depends
 * on how it overflows its frame.
 */

import { onAssetContentChanged } from '../render/media/asset-content.ts';

/** How many sizes are kept (a project uses a handful of pictures). */
const KEPT = 64;
/** How long a picture that could not be read is not asked for again, ms: callers ask at every draw. */
const RETRY_AFTER_MS = 5000;

interface Reading {
  /** Null while it loads, or when it could not be read. */
  size: { w: number; h: number } | null;
  /** When it was found unreadable (`Date.now()`); null while it loads or once it is read. */
  failedAt: number | null;
  /** Who asked for it while it loads. */
  readonly askers: (() => void)[];
}

const readings = new Map<string, Reading>();

// A linked file's key stays when its original is replaced, goes away or comes back: read again.
onAssetContentChanged((key) => readings.delete(key));

/**
 * The size of the picture `sha256`, or undefined while it loads or when it cannot be read
 * (`loaded` is called once it has loaded or failed; every caller that asked while it loaded is told).
 */
export function pictureSizeOf(
  sha256: string,
  loaded: () => void,
): { w: number; h: number } | undefined {
  const kept = readings.get(sha256);
  if (
    kept !== undefined &&
    (kept.failedAt === null || Date.now() - kept.failedAt < RETRY_AFTER_MS)
  ) {
    if (kept.size === null && kept.failedAt === null) kept.askers.push(loaded);
    return kept.size ?? undefined;
  }
  if (readings.size >= KEPT) readings.clear();
  const reading: Reading = { size: null, failedAt: null, askers: [loaded] };
  readings.set(sha256, reading);
  const image = new Image();
  const done = (): void => {
    if (image.naturalWidth > 0) reading.size = { w: image.naturalWidth, h: image.naturalHeight };
    else reading.failedAt = Date.now();
    for (const asker of reading.askers.splice(0)) asker();
  };
  image.addEventListener('load', done);
  image.addEventListener('error', done);
  image.src = `ord://asset/${sha256}`;
  return undefined;
}
